//! Steam sign-in on a sync server: a login this app starts, finished by the
//! browser's callback link.

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};
use tauri::Manager;
use ts_rs::TS;

use super::links::{
  CALLBACK_CODE_PARAM, CALLBACK_SERVER_PARAM, CALLBACK_STATE_PARAM, EVENT_SYNC_LOGIN_COMPLETED,
  EVENT_SYNC_LOGIN_FAILED,
};
use super::origin::{parse_origin, post_json};
use super::tokens::{StoredToken, save_token};
use crate::app_runtime::AppHandle;
use crate::deep_link::emit_to_main_window;
use crate::errors::Error;

const PENDING_TTL: Duration = Duration::from_secs(10 * 60);
const MAX_PENDING: usize = 4;
const SECRET_BYTES: usize = 32;

struct PendingLogin {
  origin: String,
  state: String,
  secret: String,
  started_at: Instant,
}

/// Logins this app started and whose browser callback has not arrived yet.
#[derive(Default)]
pub struct PendingSyncLogins(Mutex<Vec<PendingLogin>>);

impl PendingSyncLogins {
  fn insert(&self, login: PendingLogin, now: Instant) {
    let mut pending = self.0.lock().unwrap_or_else(PoisonError::into_inner);
    pending.retain(|existing| now.duration_since(existing.started_at) < PENDING_TTL);
    if pending.len() >= MAX_PENDING {
      pending.remove(0);
    }
    pending.push(login);
  }

  /// Consumes the login only when both `state` and `origin` match an unexpired entry.
  fn take(&self, state: &str, origin: &str, now: Instant) -> Option<PendingLogin> {
    let mut pending = self.0.lock().unwrap_or_else(PoisonError::into_inner);
    pending.retain(|existing| now.duration_since(existing.started_at) < PENDING_TTL);
    let index = pending
      .iter()
      .position(|login| login.state == state && login.origin == origin)?;
    Some(pending.remove(index))
  }
}

#[derive(Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SyncLoginStart {
  pub url: String,
}

#[derive(Clone, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SyncLoginCompleted {
  pub server: String,
  pub steam_id: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum SyncLoginFailureReason {
  Rejected,
  Unavailable,
  InvalidResponse,
  StorageFailed,
}

#[derive(Clone, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SyncLoginFailed {
  pub server: String,
  pub reason: SyncLoginFailureReason,
}

#[derive(Deserialize)]
struct StartResponse {
  url: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExchangeResponse {
  token: String,
  steam_id: String,
}

fn is_generated_token(value: &str) -> bool {
  value.len() == 43
    && value
      .bytes()
      .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}

fn is_steam_id64(value: &str) -> bool {
  value.len() == 17 && value.bytes().all(|byte| byte.is_ascii_digit())
}

fn generate_secret() -> Result<String, Error> {
  let mut bytes = [0u8; SECRET_BYTES];
  getrandom::fill(&mut bytes)
    .map_err(|e| Error::InvalidInput(format!("No secure random source: {e}")))?;
  Ok(URL_SAFE_NO_PAD.encode(bytes))
}

fn challenge_for(secret: &str) -> String {
  hex::encode(Sha256::digest(secret.as_bytes()))
}

/// The sign-in page URL the server returned, checked to stay on that server,
/// and the login `state` it carries.
fn login_page_state(url: &str, origin: &str) -> Option<String> {
  let url = reqwest::Url::parse(url).ok()?;
  if url.origin().ascii_serialization() != origin
    || !url.username().is_empty()
    || url.password().is_some()
  {
    return None;
  }
  let state = url
    .query_pairs()
    .find(|(key, _)| key == "state")
    .map(|(_, value)| value.into_owned())?;
  is_generated_token(&state).then_some(state)
}

/// Starts a sign-in on `origin` and returns the page the browser opens.
pub async fn start(origin: String, pending: &PendingSyncLogins) -> Result<SyncLoginStart, Error> {
  let secret = generate_secret()?;
  let challenge = challenge_for(&secret);

  let (status, body) = post_json(
    format!("{origin}/auth/login/start"),
    &serde_json::json!({ "challenge": challenge }),
    None,
  )
  .await?;
  if !(200..300).contains(&status) {
    log::warn!("Sync server refused to start a sign-in: HTTP {status}");
    return Err(Error::Network(format!(
      "Sync server refused the sign-in (HTTP {status})"
    )));
  }
  let start: StartResponse = serde_json::from_value(body)
    .map_err(|_| Error::Network("Sync server returned an invalid sign-in link".to_string()))?;
  let state = login_page_state(&start.url, &origin).ok_or_else(|| {
    Error::Network("Sync server returned a sign-in link for another address".to_string())
  })?;

  let now = Instant::now();
  pending.insert(
    PendingLogin {
      origin,
      state,
      secret,
      started_at: now,
    },
    now,
  );
  Ok(SyncLoginStart { url: start.url })
}

/// Finishes a login from the browser callback. Callbacks that match no login
/// this app started, or whose login expired, are dropped.
pub fn handle_callback(app_handle: &AppHandle, params: &HashMap<String, String>) {
  let field = |name: &str| params.get(name).map(String::as_str).unwrap_or_default();
  let code = field(CALLBACK_CODE_PARAM);
  let state = field(CALLBACK_STATE_PARAM);
  let Ok(server) = parse_origin(field(CALLBACK_SERVER_PARAM)) else {
    log::warn!("Ignored a sync sign-in callback with an invalid server");
    return;
  };
  if !is_generated_token(code) || !is_generated_token(state) {
    log::warn!("Ignored a malformed sync sign-in callback");
    return;
  }
  let Some(login) = app_handle
    .state::<PendingSyncLogins>()
    .take(state, &server, Instant::now())
  else {
    log::warn!("Ignored a sync sign-in callback that matches no pending sign-in");
    return;
  };

  let app_handle = app_handle.clone();
  let code = code.to_string();
  tauri::async_runtime::spawn(async move {
    let origin = login.origin.clone();
    let event = match exchange(&app_handle, login, &code).await {
      Ok(steam_id) => emit_to_main_window(
        &app_handle,
        EVENT_SYNC_LOGIN_COMPLETED,
        SyncLoginCompleted {
          server: origin,
          steam_id,
        },
      ),
      Err(reason) => {
        log::warn!("Sync sign-in failed: {reason:?}");
        emit_to_main_window(
          &app_handle,
          EVENT_SYNC_LOGIN_FAILED,
          SyncLoginFailed {
            server: origin,
            reason,
          },
        )
      }
    };
    if let Err(error) = event {
      log::error!("Could not report the sync sign-in result: {error}");
    }
  });
}

async fn exchange(
  app_handle: &AppHandle,
  login: PendingLogin,
  code: &str,
) -> Result<String, SyncLoginFailureReason> {
  let (status, body) = post_json(
    format!("{}/auth/login/exchange", login.origin),
    &serde_json::json!({ "code": code, "secret": login.secret }),
    None,
  )
  .await
  .map_err(|_| SyncLoginFailureReason::Unavailable)?;
  match status {
    200..=299 => {}
    400..=499 => return Err(SyncLoginFailureReason::Rejected),
    _ => return Err(SyncLoginFailureReason::Unavailable),
  }
  let response: ExchangeResponse =
    serde_json::from_value(body).map_err(|_| SyncLoginFailureReason::InvalidResponse)?;
  if !is_generated_token(&response.token) || !is_steam_id64(&response.steam_id) {
    return Err(SyncLoginFailureReason::InvalidResponse);
  }
  let stored = StoredToken {
    token: response.token,
    steam_id: response.steam_id,
  };
  save_token(app_handle, &login.origin, Some(&stored))
    .map_err(|_| SyncLoginFailureReason::StorageFailed)?;
  Ok(stored.steam_id)
}

#[cfg(test)]
mod tests {
  use super::*;

  const STATE: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const OTHER_STATE: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
  const ORIGIN: &str = "https://sync.example.com";

  fn login(state: &str, origin: &str, started_at: Instant) -> PendingLogin {
    PendingLogin {
      origin: origin.to_string(),
      state: state.to_string(),
      secret: "secret".to_string(),
      started_at,
    }
  }

  #[test]
  fn callback_must_match_state_and_server() {
    let now = Instant::now();
    let pending = PendingSyncLogins::default();
    pending.insert(login(STATE, ORIGIN, now), now);

    assert!(pending.take(OTHER_STATE, ORIGIN, now).is_none());
    assert!(
      pending
        .take(STATE, "https://evil.example.com", now)
        .is_none()
    );
    assert!(pending.take(STATE, ORIGIN, now).is_some());
  }

  #[test]
  fn pending_login_is_consumed_once() {
    let now = Instant::now();
    let pending = PendingSyncLogins::default();
    pending.insert(login(STATE, ORIGIN, now), now);

    assert!(pending.take(STATE, ORIGIN, now).is_some());
    assert!(pending.take(STATE, ORIGIN, now).is_none());
  }

  #[test]
  fn pending_login_expires() {
    let start = Instant::now();
    let pending = PendingSyncLogins::default();
    pending.insert(login(STATE, ORIGIN, start), start);

    assert!(pending.take(STATE, ORIGIN, start + PENDING_TTL).is_none());
  }

  #[test]
  fn oldest_pending_login_is_dropped_at_capacity() {
    let start = Instant::now();
    let pending = PendingSyncLogins::default();
    pending.insert(login(STATE, ORIGIN, start), start);
    for index in 0..MAX_PENDING {
      let state = format!("{}{index}", &OTHER_STATE[1..]);
      pending.insert(login(&state, ORIGIN, start), start);
    }

    assert!(pending.take(STATE, ORIGIN, start).is_none());
    assert!(
      pending
        .take(&format!("{}0", &OTHER_STATE[1..]), ORIGIN, start)
        .is_some()
    );
  }

  #[test]
  fn login_page_must_stay_on_the_server() {
    let url = format!("{ORIGIN}/auth/steam/begin?state={STATE}");
    assert_eq!(login_page_state(&url, ORIGIN).as_deref(), Some(STATE));
    assert!(
      login_page_state(
        &format!("https://evil.example.com/auth/steam/begin?state={STATE}"),
        ORIGIN
      )
      .is_none()
    );
    assert!(login_page_state(&format!("{ORIGIN}/auth/steam/begin?state=short"), ORIGIN).is_none());
    assert!(login_page_state("javascript:alert(1)", ORIGIN).is_none());
  }

  #[test]
  fn secret_and_challenge_match_the_server_contract() {
    let secret = generate_secret().unwrap();
    assert_eq!(secret.len(), 43);
    assert!(is_generated_token(&secret));
    assert_ne!(secret, generate_secret().unwrap());
    assert_eq!(
      challenge_for("abc"),
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
  }

  #[test]
  fn login_events_match_the_frontend_schemas() {
    assert_eq!(
      serde_json::to_value(SyncLoginCompleted {
        server: ORIGIN.into(),
        steam_id: "76561198000000001".into(),
      })
      .unwrap(),
      serde_json::json!({ "server": ORIGIN, "steamId": "76561198000000001" })
    );
    for (reason, expected) in [
      (SyncLoginFailureReason::Rejected, "rejected"),
      (SyncLoginFailureReason::Unavailable, "unavailable"),
      (SyncLoginFailureReason::InvalidResponse, "invalidResponse"),
      (SyncLoginFailureReason::StorageFailed, "storageFailed"),
    ] {
      assert_eq!(
        serde_json::to_value(SyncLoginFailed {
          server: ORIGIN.into(),
          reason,
        })
        .unwrap()["reason"],
        expected
      );
    }
  }
}
