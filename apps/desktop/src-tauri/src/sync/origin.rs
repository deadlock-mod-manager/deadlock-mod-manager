//! A sync server's origin and the HTTP calls made to it.

use serde::{Deserialize, Serialize};
use std::time::Duration;
use ts_rs::TS;

use crate::errors::Error;

/// Mirror `SYNC_SERVER_APP` and `SYNC_PROTOCOL_VERSION` in
/// `packages/shared/src/schemas/sync-login.schemas.ts`.
pub(super) const SERVER_APP: &str = "deadlock-mod-manager-sync";
pub(super) const PROTOCOL_VERSION: u64 = 1;
const MAX_INFO_BYTES: usize = 4 * 1024;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(15);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_RESPONSE_BYTES: usize = 4 * 1024 * 1024;
const LOCAL_HOSTS: [&str; 2] = ["localhost", "127.0.0.1"];

#[derive(Debug, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum SyncServerInfo {
  Ok {
    #[ts(type = "number")]
    protocol: u64,
  },
  Unreachable,
  NotASyncServer,
  IncompatibleProtocol,
}

#[derive(Deserialize)]
struct InfoBody {
  app: String,
  #[serde(default)]
  protocol: serde_json::Value,
}

/// Returns the canonical origin of a sync server: https, or http for a local
/// host, with no path, query, fragment or credentials.
pub fn parse_origin(input: &str) -> Result<String, Error> {
  let invalid = || Error::InvalidInput("Sync server must be an https origin".to_string());
  let url = reqwest::Url::parse(input.trim()).map_err(|_| invalid())?;
  let host = url.host_str().ok_or_else(invalid)?;
  let secure = url.scheme() == "https" || (url.scheme() == "http" && LOCAL_HOSTS.contains(&host));
  if !secure
    || !url.username().is_empty()
    || url.password().is_some()
    || url.path() != "/"
    || url.query().is_some()
    || url.fragment().is_some()
  {
    return Err(invalid());
  }
  Ok(url.origin().ascii_serialization())
}

pub(super) fn request_url(origin: &str, route: &str) -> Result<reqwest::Url, Error> {
  let invalid = || Error::InvalidInput("Sync route must be a /v1/ path".to_string());
  if !route.starts_with("/v1/") || route.contains('\\') || route.contains('#') {
    return Err(invalid());
  }
  let url = reqwest::Url::parse(&format!("{origin}{route}")).map_err(|_| invalid())?;
  if url.origin().ascii_serialization() != origin || !url.path().starts_with("/v1/") {
    return Err(invalid());
  }
  Ok(url)
}

pub(super) fn http_client() -> Result<reqwest::Client, Error> {
  crate::proxy::build_http_client(|builder| {
    builder
      .redirect(reqwest::redirect::Policy::none())
      .referer(false)
      .connect_timeout(CONNECT_TIMEOUT)
      .timeout(REQUEST_TIMEOUT)
      .user_agent(concat!("DeadlockModManager/", env!("CARGO_PKG_VERSION")))
  })
}

pub(super) fn network_error(error: &reqwest::Error) -> Error {
  let message = if error.is_timeout() {
    "Sync server did not answer in time".to_string()
  } else if error.is_connect() {
    "Could not reach the sync server".to_string()
  } else {
    "Sync server request failed".to_string()
  };
  Error::Network(message)
}

/// The response body, or `None` when it is larger than `max_bytes`.
async fn read_capped(
  response: &mut reqwest::Response,
  max_bytes: usize,
) -> Result<Option<Vec<u8>>, reqwest::Error> {
  if response
    .content_length()
    .is_some_and(|length| length > max_bytes as u64)
  {
    return Ok(None);
  }
  let mut body = Vec::new();
  while let Some(chunk) = response.chunk().await? {
    if body.len() + chunk.len() > max_bytes {
      return Ok(None);
    }
    body.extend_from_slice(&chunk);
  }
  Ok(Some(body))
}

pub(super) async fn read_json(
  mut response: reqwest::Response,
) -> Result<(u16, serde_json::Value), Error> {
  let status = response.status().as_u16();
  let body = read_capped(&mut response, MAX_RESPONSE_BYTES)
    .await
    .map_err(|e| network_error(&e))?
    .ok_or_else(|| Error::Network("Sync server response is too large".to_string()))?;
  if body.is_empty() {
    return Ok((status, serde_json::Value::Null));
  }
  let json = serde_json::from_slice(&body)
    .map_err(|_| Error::Network("Sync server returned invalid JSON".to_string()))?;
  Ok((status, json))
}

pub(super) async fn post_json(
  url: String,
  body: &serde_json::Value,
  token: Option<&str>,
) -> Result<(u16, serde_json::Value), Error> {
  let mut request = http_client()?.post(url).json(body);
  if let Some(token) = token {
    request = request.bearer_auth(token);
  }
  let response = request.send().await.map_err(|e| network_error(&e))?;
  read_json(response).await
}

/// A gateway error means the server behind it is down; any other answer that
/// is not this app's `/info` document means the address is something else.
fn classify_info(status: u16, body: Option<&[u8]>) -> SyncServerInfo {
  if status >= 500 {
    return SyncServerInfo::Unreachable;
  }
  let info = body
    .filter(|_| (200..300).contains(&status))
    .and_then(|body| serde_json::from_slice::<InfoBody>(body).ok());
  match info {
    Some(info) if info.app == SERVER_APP => {
      if info.protocol.as_u64() == Some(PROTOCOL_VERSION) {
        SyncServerInfo::Ok {
          protocol: PROTOCOL_VERSION,
        }
      } else {
        SyncServerInfo::IncompatibleProtocol
      }
    }
    _ => SyncServerInfo::NotASyncServer,
  }
}

/// Asks the server's public `/info` whether it is a compatible sync server.
pub async fn server_info(origin: &str) -> Result<SyncServerInfo, Error> {
  let mut response = match http_client()?.get(format!("{origin}/info")).send().await {
    Ok(response) => response,
    Err(error) => {
      log::info!("{}", network_error(&error));
      return Ok(SyncServerInfo::Unreachable);
    }
  };
  let status = response.status().as_u16();
  Ok(match read_capped(&mut response, MAX_INFO_BYTES).await {
    Ok(body) => classify_info(status, body.as_deref()),
    Err(_) => SyncServerInfo::Unreachable,
  })
}

#[cfg(test)]
mod tests {
  use super::*;

  const ORIGIN: &str = "https://sync.example.com";

  #[test]
  fn accepts_https_and_local_http_origins() {
    assert_eq!(parse_origin("https://sync.example.com/").unwrap(), ORIGIN);
    assert_eq!(parse_origin(" https://SYNC.example.com ").unwrap(), ORIGIN);
    assert_eq!(
      parse_origin("http://localhost:3010").unwrap(),
      "http://localhost:3010"
    );
    assert_eq!(
      parse_origin("http://127.0.0.1:3010").unwrap(),
      "http://127.0.0.1:3010"
    );
  }

  #[test]
  fn rejects_insecure_or_non_origin_servers() {
    for input in [
      "http://sync.example.com",
      "http://192.168.1.2:3010",
      "https://sync.example.com/api",
      "https://sync.example.com/?x=1",
      "https://sync.example.com/?",
      "https://sync.example.com/#frag",
      "https://user:pass@sync.example.com",
      "ftp://sync.example.com",
      "file:///C:/sync",
      "sync.example.com",
    ] {
      assert!(parse_origin(input).is_err(), "{input}");
    }
  }

  #[test]
  fn routes_stay_under_v1_on_the_same_origin() {
    assert_eq!(
      request_url(ORIGIN, "/v1/squads?limit=5").unwrap().as_str(),
      "https://sync.example.com/v1/squads?limit=5"
    );
    for route in [
      "/auth/logout",
      "v1/squads",
      "/v1/../auth/logout",
      "/v1/%2e%2e/auth/logout",
      "/v1\\..\\auth",
      "//evil.example.com/v1/x",
      "/v1/x#y",
      "https://evil.example.com/v1/x",
    ] {
      assert!(request_url(ORIGIN, route).is_err(), "{route}");
    }
    assert!(
      request_url(ORIGIN, "/v1/@evil.example.com/x")
        .is_ok_and(|url| { url.origin().ascii_serialization() == ORIGIN })
    );
  }

  #[test]
  fn server_info_matches_the_frontend_schema() {
    for (info, expected) in [
      (
        SyncServerInfo::Ok { protocol: 1 },
        serde_json::json!({ "status": "ok", "protocol": 1 }),
      ),
      (
        SyncServerInfo::Unreachable,
        serde_json::json!({ "status": "unreachable" }),
      ),
      (
        SyncServerInfo::NotASyncServer,
        serde_json::json!({ "status": "notASyncServer" }),
      ),
      (
        SyncServerInfo::IncompatibleProtocol,
        serde_json::json!({ "status": "incompatibleProtocol" }),
      ),
    ] {
      assert_eq!(serde_json::to_value(info).unwrap(), expected);
    }
  }

  #[test]
  fn classifies_the_info_answer() {
    let info = |status: u16, body: &str| classify_info(status, Some(body.as_bytes()));
    assert_eq!(
      info(
        200,
        r#"{"app":"deadlock-mod-manager-sync","protocol":1,"extra":true}"#
      ),
      SyncServerInfo::Ok { protocol: 1 }
    );
    for body in [
      r#"{"app":"deadlock-mod-manager-sync","protocol":2,"newField":[]}"#,
      r#"{"app":"deadlock-mod-manager-sync","protocol":0}"#,
      r#"{"app":"deadlock-mod-manager-sync","protocol":"1"}"#,
      r#"{"app":"deadlock-mod-manager-sync"}"#,
    ] {
      assert_eq!(
        info(200, body),
        SyncServerInfo::IncompatibleProtocol,
        "{body}"
      );
    }
    for (status, body) in [
      (200, r#"{"app":"other-app","protocol":1}"#),
      (200, r#"{"protocol":1}"#),
      (200, "<!doctype html><html></html>"),
      (200, ""),
      (404, r#"{"error":"Not found"}"#),
      (404, r#"{"app":"deadlock-mod-manager-sync","protocol":1}"#),
      (301, ""),
    ] {
      assert_eq!(
        info(status, body),
        SyncServerInfo::NotASyncServer,
        "{status} {body}"
      );
    }
    assert_eq!(classify_info(200, None), SyncServerInfo::NotASyncServer);
    assert_eq!(info(502, ""), SyncServerInfo::Unreachable);
  }
}
