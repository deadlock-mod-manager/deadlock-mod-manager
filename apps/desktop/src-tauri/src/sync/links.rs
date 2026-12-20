//! The `sync/callback` and `sync/join` deep links, and the events they raise.

use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};
use ts_rs::TS;

use super::origin::parse_origin;
use crate::app_runtime::AppHandle;
use crate::deep_link::emit_to_main_window;

/// Mirrors `SYNC_LOGIN_CALLBACK_*` in `packages/shared/src/schemas/sync-login.schemas.ts`.
pub const CALLBACK_PATH: &str = "sync/callback";
pub(super) const CALLBACK_CODE_PARAM: &str = "code";
pub(super) const CALLBACK_STATE_PARAM: &str = "state";
pub(super) const CALLBACK_SERVER_PARAM: &str = "server";
/// Mirrors `SYNC_JOIN_CALLBACK_PATH`; the invite link reuses the `server` and `code` params.
pub const JOIN_PATH: &str = "sync/join";
/// Mirrors the code bounds of `joinSquadInputSchema`.
const INVITE_CODE_LENGTH: std::ops::RangeInclusive<usize> = 16..=64;

pub const EVENT_SYNC_LOGIN_COMPLETED: &str = "sync-login-completed";
pub const EVENT_SYNC_LOGIN_FAILED: &str = "sync-login-failed";
pub const EVENT_SYNC_JOIN_REQUESTED: &str = "sync-join-requested";

/// A squad invite opened from a link, not yet shown to the user.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SyncJoinLink {
  pub server: String,
  pub code: String,
}

/// The latest invite link, held until the webview takes it, so a link that
/// started the app is not lost before any listener exists.
static PENDING_JOIN: Mutex<Option<SyncJoinLink>> = Mutex::new(None);

fn link_query<'a>(data_part: &'a str, link_path: &str) -> Option<&'a str> {
  let (path, query) = data_part.split_once('?')?;
  (path.strip_prefix("//")?.trim_end_matches('/') == link_path).then_some(query)
}

/// The query of a `sync/callback` deep link, given the part after the scheme.
pub fn callback_query(data_part: &str) -> Option<&str> {
  link_query(data_part, CALLBACK_PATH)
}

/// The query of a `sync/join` deep link, given the part after the scheme.
pub fn join_query(data_part: &str) -> Option<&str> {
  link_query(data_part, JOIN_PATH)
}

fn is_invite_code(value: &str) -> bool {
  INVITE_CODE_LENGTH.contains(&value.len())
    && value
      .bytes()
      .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}

fn parse_join(params: &HashMap<String, String>) -> Option<SyncJoinLink> {
  let server = parse_origin(params.get(CALLBACK_SERVER_PARAM)?).ok()?;
  let code = params.get(CALLBACK_CODE_PARAM)?;
  is_invite_code(code).then(|| SyncJoinLink {
    server,
    code: code.clone(),
  })
}

/// Holds a valid invite for the webview, which shows the server and asks
/// before anything is sent to it. The code is a secret, so it is never logged.
pub fn handle_join(app_handle: &AppHandle, params: &HashMap<String, String>) {
  let Some(link) = parse_join(params) else {
    log::warn!("Ignored an invalid squad invite link");
    return;
  };
  *PENDING_JOIN.lock().unwrap_or_else(PoisonError::into_inner) = Some(link);
  if let Err(error) = emit_to_main_window(app_handle, EVENT_SYNC_JOIN_REQUESTED, ()) {
    log::error!("Could not report the squad invite link: {error}");
  }
}

/// The invite link a deep link left waiting, handed out once.
pub fn take_pending_join() -> Option<SyncJoinLink> {
  PENDING_JOIN
    .lock()
    .unwrap_or_else(PoisonError::into_inner)
    .take()
}

#[cfg(test)]
mod tests {
  use super::super::origin::{PROTOCOL_VERSION, SERVER_APP};
  use super::*;

  const ORIGIN: &str = "https://sync.example.com";

  #[test]
  fn recognises_only_the_callback_path() {
    assert_eq!(callback_query("//sync/callback?code=x"), Some("code=x"));
    assert_eq!(callback_query("//sync/callback/?code=x"), Some("code=x"));
    assert_eq!(callback_query("//sync/callbackx?code=x"), None);
    assert_eq!(callback_query("//sync/callback"), None);
  }

  #[test]
  fn recognises_only_the_join_path() {
    assert_eq!(join_query("//sync/join?code=x"), Some("code=x"));
    assert_eq!(join_query("//sync/join/?code=x"), Some("code=x"));
    assert_eq!(join_query("//sync/joinx?code=x"), None);
    assert_eq!(join_query("//sync/callback?code=x"), None);
    assert_eq!(callback_query("//sync/join?code=x"), None);
    assert_eq!(join_query("//sync/join"), None);
  }

  #[test]
  fn join_link_needs_a_safe_server_and_code() {
    const CODE: &str = "Ab3_dE-fGh1jKl2mNo3p";
    let params = |server: &str, code: &str| {
      HashMap::from([
        ("server".to_string(), server.to_string()),
        ("code".to_string(), code.to_string()),
      ])
    };
    assert_eq!(
      parse_join(&params("https://Sync.Example.com/", CODE)),
      Some(SyncJoinLink {
        server: ORIGIN.into(),
        code: CODE.into(),
      })
    );
    assert!(parse_join(&params("http://localhost:3000", CODE)).is_some());
    let too_long = "a".repeat(65);
    for (server, code) in [
      ("http://sync.example.com", CODE),
      ("https://sync.example.com/join", CODE),
      ("https://user:pass@sync.example.com", CODE),
      ("not a url", CODE),
      (ORIGIN, "short"),
      (ORIGIN, "../../auth/logout/xxxxxxxxxx"),
      (ORIGIN, too_long.as_str()),
    ] {
      assert_eq!(parse_join(&params(server, code)), None, "{server} {code}");
    }
    assert_eq!(
      parse_join(&HashMap::from([("server".to_string(), ORIGIN.to_string())])),
      None
    );
    assert_eq!(
      parse_join(&HashMap::from([("code".to_string(), CODE.to_string())])),
      None
    );
  }

  #[test]
  fn join_link_matches_the_frontend_schema() {
    assert_eq!(
      serde_json::to_value(SyncJoinLink {
        server: ORIGIN.into(),
        code: "code".into(),
      })
      .unwrap(),
      serde_json::json!({ "server": ORIGIN, "code": "code" })
    );
  }

  #[test]
  fn callback_constants_match_the_shared_schema() {
    let shared = include_str!("../../../../../packages/shared/src/schemas/sync-login.schemas.ts");
    for (name, value) in [
      ("SYNC_LOGIN_CALLBACK_PATH", CALLBACK_PATH),
      ("SYNC_LOGIN_CALLBACK_CODE_PARAM", CALLBACK_CODE_PARAM),
      ("SYNC_LOGIN_CALLBACK_STATE_PARAM", CALLBACK_STATE_PARAM),
      ("SYNC_LOGIN_CALLBACK_SERVER_PARAM", CALLBACK_SERVER_PARAM),
      ("SYNC_JOIN_CALLBACK_PATH", JOIN_PATH),
      ("SYNC_SERVER_APP", SERVER_APP),
    ] {
      assert!(
        shared.contains(&format!("export const {name} = \"{value}\";")),
        "{name}"
      );
    }
    assert!(shared.contains(&format!(
      "export const SYNC_PROTOCOL_VERSION = {PROTOCOL_VERSION};"
    )));
  }
}
