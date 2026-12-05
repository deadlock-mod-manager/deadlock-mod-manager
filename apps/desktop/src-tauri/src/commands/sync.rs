//! Sign-in to user-chosen sync servers over Steam OpenID and token-bearing
//! requests to them. The login secret never leaves Rust, and no command hands
//! a token to the webview: it only names a server origin and a `/v1/` route.
//! The tokens are stored in the app's state store, which the webview can load
//! through `store:default` like any file that permission resolves.

use crate::app_runtime::AppHandle;
use crate::deep_link::{
  EVENT_SYNC_JOIN_REQUESTED, EVENT_SYNC_LOGIN_COMPLETED, EVENT_SYNC_LOGIN_FAILED,
  emit_to_main_window,
};
use crate::errors::Error;
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{Manager, State};
use tauri_plugin_store::StoreExt;

/// Mirrors `SYNC_LOGIN_CALLBACK_*` in `packages/shared/src/schemas/sync-login.schemas.ts`.
pub const CALLBACK_PATH: &str = "sync/callback";
const CALLBACK_CODE_PARAM: &str = "code";
const CALLBACK_STATE_PARAM: &str = "state";
const CALLBACK_SERVER_PARAM: &str = "server";
/// Mirrors `SYNC_JOIN_CALLBACK_PATH`; the invite link reuses the `server` and `code` params.
pub const JOIN_PATH: &str = "sync/join";
/// Mirrors the code bounds of `joinSquadInputSchema`.
const INVITE_CODE_LENGTH: std::ops::RangeInclusive<usize> = 16..=64;
/// Mirror `SYNC_SERVER_APP` and `SYNC_PROTOCOL_VERSION` in the same shared file.
const SERVER_APP: &str = "deadlock-mod-manager-sync";
const PROTOCOL_VERSION: u64 = 1;
const MAX_INFO_BYTES: usize = 4 * 1024;

const TOKEN_KEY_PREFIX: &str = "sync_token:";
const PENDING_TTL: Duration = Duration::from_secs(10 * 60);
const MAX_PENDING: usize = 4;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(15);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_RESPONSE_BYTES: usize = 4 * 1024 * 1024;
const SECRET_BYTES: usize = 32;
const LOCAL_HOSTS: [&str; 2] = ["localhost", "127.0.0.1"];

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
    let mut pending = self
      .0
      .lock()
      .unwrap_or_else(|poisoned| poisoned.into_inner());
    pending.retain(|existing| now.duration_since(existing.started_at) < PENDING_TTL);
    if pending.len() >= MAX_PENDING {
      pending.remove(0);
    }
    pending.push(login);
  }

  /// Consumes the login only when both `state` and `origin` match an unexpired entry.
  fn take(&self, state: &str, origin: &str, now: Instant) -> Option<PendingLogin> {
    let mut pending = self
      .0
      .lock()
      .unwrap_or_else(|poisoned| poisoned.into_inner());
    pending.retain(|existing| now.duration_since(existing.started_at) < PENDING_TTL);
    let index = pending
      .iter()
      .position(|login| login.state == state && login.origin == origin)?;
    Some(pending.remove(index))
  }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredToken {
  token: String,
  steam_id: String,
}

/// A squad invite opened from a link, not yet shown to the user.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncJoinLink {
  pub server: String,
  pub code: String,
}

/// The latest invite link, held until the webview takes it, so a link that
/// started the app is not lost before any listener exists.
static PENDING_JOIN: Mutex<Option<SyncJoinLink>> = Mutex::new(None);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncLoginStart {
  pub url: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncLoginStatus {
  pub signed_in: bool,
  pub steam_id: Option<String>,
}

#[derive(Serialize)]
pub struct SyncResponse {
  pub status: u16,
  pub body: serde_json::Value,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncLoginCompleted {
  pub server: String,
  pub steam_id: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SyncLoginFailureReason {
  Rejected,
  Unavailable,
  InvalidResponse,
  StorageFailed,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncLoginFailed {
  pub server: String,
  pub reason: SyncLoginFailureReason,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum SyncServerInfo {
  Ok { protocol: u64 },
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

fn is_generated_token(value: &str) -> bool {
  value.len() == 43
    && value
      .bytes()
      .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}

fn is_invite_code(value: &str) -> bool {
  INVITE_CODE_LENGTH.contains(&value.len())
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

const ALLOWED_METHODS: [&str; 5] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

fn request_url(origin: &str, route: &str) -> Result<reqwest::Url, Error> {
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

fn http_client() -> Result<reqwest::Client, Error> {
  crate::proxy::build_http_client(|builder| {
    builder
      .redirect(reqwest::redirect::Policy::none())
      .referer(false)
      .connect_timeout(CONNECT_TIMEOUT)
      .timeout(REQUEST_TIMEOUT)
      .user_agent(concat!("DeadlockModManager/", env!("CARGO_PKG_VERSION")))
  })
}

fn network_error(error: &reqwest::Error) -> Error {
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

async fn read_json(mut response: reqwest::Response) -> Result<(u16, serde_json::Value), Error> {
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

async fn post_json(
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

/// Only the sync server's own `{ error, code }` answer revokes the token; a 401
/// from a proxy or a misrouted request may pass, and wiping would sign the user out.
fn server_rejected_token(status: u16, body: &serde_json::Value) -> bool {
  status == 401
    && body.get("error").is_some_and(serde_json::Value::is_string)
    && body.get("code").is_some_and(serde_json::Value::is_string)
}

fn token_key(origin: &str) -> String {
  format!("{TOKEN_KEY_PREFIX}{origin}")
}

fn load_token(app_handle: &AppHandle, origin: &str) -> Result<Option<StoredToken>, Error> {
  let store = app_handle
    .store(crate::runtime_environment::state_store_path())
    .map_err(|e| Error::InvalidInput(format!("Failed to access store: {e}")))?;
  Ok(
    store
      .get(token_key(origin))
      .and_then(|value| serde_json::from_value(value).ok()),
  )
}

fn save_token(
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

#[tauri::command]
pub async fn sync_server_info(server_origin: String) -> Result<SyncServerInfo, Error> {
  let origin = parse_origin(&server_origin)?;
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

#[tauri::command]
pub async fn sync_login_start(
  server_origin: String,
  pending: State<'_, PendingSyncLogins>,
) -> Result<SyncLoginStart, Error> {
  let origin = parse_origin(&server_origin)?;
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

#[tauri::command]
pub async fn sync_login_status(
  app_handle: AppHandle,
  server_origin: String,
) -> Result<SyncLoginStatus, Error> {
  let origin = parse_origin(&server_origin)?;
  let steam_id = load_token(&app_handle, &origin)?.map(|stored| stored.steam_id);
  Ok(SyncLoginStatus {
    signed_in: steam_id.is_some(),
    steam_id,
  })
}

#[tauri::command]
pub async fn sync_logout(app_handle: AppHandle, server_origin: String) -> Result<(), Error> {
  let origin = parse_origin(&server_origin)?;
  let Some(stored) = load_token(&app_handle, &origin)? else {
    return Ok(());
  };
  save_token(&app_handle, &origin, None)?;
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

#[tauri::command]
pub async fn sync_request(
  app_handle: AppHandle,
  server_origin: String,
  method: String,
  route: String,
  body: Option<serde_json::Value>,
) -> Result<SyncResponse, Error> {
  let origin = parse_origin(&server_origin)?;
  let url = request_url(&origin, &route)?;
  if !ALLOWED_METHODS.contains(&method.as_str()) {
    return Err(Error::InvalidInput(format!("Unsupported method {method}")));
  }
  let stored = load_token(&app_handle, &origin)?
    .ok_or_else(|| Error::InvalidInput("Not signed in to this sync server".to_string()))?;

  let method = reqwest::Method::from_bytes(method.as_bytes())
    .map_err(|_| Error::InvalidInput("Unsupported method".to_string()))?;
  let mut request = http_client()?
    .request(method, url)
    .bearer_auth(&stored.token);
  if let Some(body) = &body {
    request = request.json(body);
  }
  let response = request.send().await.map_err(|e| network_error(&e))?;
  let (status, body) = read_json(response).await?;
  let still_current = || {
    load_token(&app_handle, &origin)
      .ok()
      .flatten()
      .is_some_and(|current| current.token == stored.token)
  };
  if server_rejected_token(status, &body) && still_current() {
    log::info!("Sync server rejected the stored token; signing out of it");
    save_token(&app_handle, &origin, None)?;
  }
  Ok(SyncResponse { status, body })
}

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
  *PENDING_JOIN
    .lock()
    .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(link);
  if let Err(error) = emit_to_main_window(app_handle, EVENT_SYNC_JOIN_REQUESTED, ()) {
    log::error!("Could not report the squad invite link: {error}");
  }
}

#[tauri::command]
pub fn sync_take_pending_join() -> Option<SyncJoinLink> {
  PENDING_JOIN
    .lock()
    .unwrap_or_else(|poisoned| poisoned.into_inner())
    .take()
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
  fn ipc_payloads_match_the_frontend_schemas() {
    let json = |value: serde_json::Result<serde_json::Value>| value.unwrap();
    assert_eq!(
      json(serde_json::to_value(SyncLoginStatus {
        signed_in: true,
        steam_id: Some("76561198000000001".into()),
      })),
      serde_json::json!({ "signedIn": true, "steamId": "76561198000000001" })
    );
    assert_eq!(
      json(serde_json::to_value(SyncLoginCompleted {
        server: ORIGIN.into(),
        steam_id: "76561198000000001".into(),
      })),
      serde_json::json!({ "server": ORIGIN, "steamId": "76561198000000001" })
    );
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
      assert_eq!(json(serde_json::to_value(info)), expected);
    }
    assert_eq!(
      json(serde_json::to_value(SyncJoinLink {
        server: ORIGIN.into(),
        code: "code".into(),
      })),
      serde_json::json!({ "server": ORIGIN, "code": "code" })
    );
    assert_eq!(
      json(serde_json::to_value(SyncResponse {
        status: 204,
        body: serde_json::Value::Null,
      })),
      serde_json::json!({ "status": 204, "body": null })
    );
    for (reason, expected) in [
      (SyncLoginFailureReason::Rejected, "rejected"),
      (SyncLoginFailureReason::Unavailable, "unavailable"),
      (SyncLoginFailureReason::InvalidResponse, "invalidResponse"),
      (SyncLoginFailureReason::StorageFailed, "storageFailed"),
    ] {
      assert_eq!(
        json(serde_json::to_value(SyncLoginFailed {
          server: ORIGIN.into(),
          reason,
        }))["reason"],
        expected
      );
    }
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
