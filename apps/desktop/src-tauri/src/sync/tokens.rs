//! The token each sync server issued, and the requests that carry it.

use serde::{Deserialize, Serialize};
use tauri_plugin_store::StoreExt;
use ts_rs::TS;

use super::origin::{http_client, network_error, post_json, read_json, request_url};
use crate::app_runtime::AppHandle;
use crate::errors::Error;

const TOKEN_KEY_PREFIX: &str = "sync_token:";
const ALLOWED_METHODS: [&str; 5] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct StoredToken {
  pub(super) token: String,
  pub(super) steam_id: String,
}

#[derive(Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SyncLoginStatus {
  pub signed_in: bool,
  pub steam_id: Option<String>,
}

#[derive(Serialize, TS)]
#[ts(export)]
pub struct SyncResponse {
  pub status: u16,
  pub body: serde_json::Value,
}

fn token_key(origin: &str) -> String {
  format!("{TOKEN_KEY_PREFIX}{origin}")
}

pub(super) fn load_token(
  app_handle: &AppHandle,
  origin: &str,
) -> Result<Option<StoredToken>, Error> {
  let store = app_handle
    .store(crate::runtime_environment::state_store_path())
    .map_err(|e| Error::InvalidInput(format!("Failed to access store: {e}")))?;
  Ok(
    store
      .get(token_key(origin))
      .and_then(|value| serde_json::from_value(value).ok()),
  )
}

pub(super) fn save_token(
  app_handle: &AppHandle,
  origin: &str,
  token: Option<&StoredToken>,
) -> Result<(), Error> {
  let store = app_handle
    .store(crate::runtime_environment::state_store_path())
    .map_err(|e| Error::InvalidInput(format!("Failed to access store: {e}")))?;
  match token {
    Some(token) => store.set(token_key(origin), serde_json::json!(token)),
    None => {
      store.delete(token_key(origin));
    }
  }
  store
    .save()
    .map_err(|e| Error::InvalidInput(format!("Failed to save store: {e}")))
}

/// Only the sync server's own `{ error, code }` answer revokes the token; a 401
/// from a proxy or a misrouted request may pass, and wiping would sign the user out.
fn server_rejected_token(status: u16, body: &serde_json::Value) -> bool {
  status == 401
    && body.get("error").is_some_and(serde_json::Value::is_string)
    && body.get("code").is_some_and(serde_json::Value::is_string)
}

pub fn login_status(app_handle: &AppHandle, origin: &str) -> Result<SyncLoginStatus, Error> {
  let steam_id = load_token(app_handle, origin)?.map(|stored| stored.steam_id);
  Ok(SyncLoginStatus {
    signed_in: steam_id.is_some(),
    steam_id,
  })
}

/// Forgets the server's token, then asks the server to revoke it.
pub async fn logout(app_handle: &AppHandle, origin: &str) -> Result<(), Error> {
  let Some(stored) = load_token(app_handle, origin)? else {
    return Ok(());
  };
  save_token(app_handle, origin, None)?;
  match post_json(
    format!("{origin}/auth/logout"),
    &serde_json::Value::Null,
    Some(&stored.token),
  )
  .await
  {
    Ok((status, _)) if (200..300).contains(&status) || status == 401 => {}
    Ok((status, _)) => log::warn!("Sync server did not revoke the token: HTTP {status}"),
    Err(error) => log::warn!("Could not revoke the sync token: {error}"),
  }
  Ok(())
}

/// Calls a `/v1/` route of `origin` with its token. The server's own 401 signs
/// out of it, unless the token changed meanwhile.
pub async fn request(
  app_handle: &AppHandle,
  origin: &str,
  method: &str,
  route: &str,
  body: Option<&serde_json::Value>,
) -> Result<SyncResponse, Error> {
  let url = request_url(origin, route)?;
  if !ALLOWED_METHODS.contains(&method) {
    return Err(Error::InvalidInput(format!("Unsupported method {method}")));
  }
  let stored = load_token(app_handle, origin)?
    .ok_or_else(|| Error::InvalidInput("Not signed in to this sync server".to_string()))?;

  let method = reqwest::Method::from_bytes(method.as_bytes())
    .map_err(|_| Error::InvalidInput("Unsupported method".to_string()))?;
  let mut request = http_client()?
    .request(method, url)
    .bearer_auth(&stored.token);
  if let Some(body) = body {
    request = request.json(body);
  }
  let response = request.send().await.map_err(|e| network_error(&e))?;
  let (status, body) = read_json(response).await?;
  let still_current = || {
    load_token(app_handle, origin)
      .ok()
      .flatten()
      .is_some_and(|current| current.token == stored.token)
  };
  if server_rejected_token(status, &body) && still_current() {
    log::info!("Sync server rejected the stored token; signing out of it");
    save_token(app_handle, origin, None)?;
  }
  Ok(SyncResponse { status, body })
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn ipc_payloads_match_the_frontend_schemas() {
    assert_eq!(
      serde_json::to_value(SyncLoginStatus {
        signed_in: true,
        steam_id: Some("76561198000000001".into()),
      })
      .unwrap(),
      serde_json::json!({ "signedIn": true, "steamId": "76561198000000001" })
    );
    assert_eq!(
      serde_json::to_value(SyncResponse {
        status: 204,
        body: serde_json::Value::Null,
      })
      .unwrap(),
      serde_json::json!({ "status": 204, "body": null })
    );
  }

  #[test]
  fn only_the_servers_own_401_revokes_the_token() {
    let server = serde_json::json!({ "error": "Unauthorized", "code": "UNAUTHORIZED_ERROR" });
    assert!(server_rejected_token(401, &server));
    assert!(!server_rejected_token(403, &server));
    assert!(!server_rejected_token(401, &serde_json::Value::Null));
    assert!(!server_rejected_token(
      401,
      &serde_json::json!({ "message": "Unauthorized" })
    ));
    assert!(!server_rejected_token(
      401,
      &serde_json::json!({ "error": "Unauthorized" })
    ));
  }
}
