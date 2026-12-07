use tauri::State;

use crate::app_runtime::AppHandle;
use crate::errors::Error;
use crate::sync::links::{self, SyncJoinLink};
use crate::sync::login::{self, PendingSyncLogins, SyncLoginStart};
use crate::sync::origin::{self, SyncServerInfo, parse_origin};
use crate::sync::tokens::{self, SyncLoginStatus, SyncResponse};

#[tauri::command]
pub async fn sync_server_info(server_origin: String) -> Result<SyncServerInfo, Error> {
  origin::server_info(&parse_origin(&server_origin)?).await
}

#[tauri::command]
pub async fn sync_login_start(
  server_origin: String,
  pending: State<'_, PendingSyncLogins>,
) -> Result<SyncLoginStart, Error> {
  login::start(parse_origin(&server_origin)?, &pending).await
}

#[tauri::command]
pub async fn sync_login_status(
  app_handle: AppHandle,
  server_origin: String,
) -> Result<SyncLoginStatus, Error> {
  tokens::login_status(&app_handle, &parse_origin(&server_origin)?)
}

#[tauri::command]
pub async fn sync_logout(app_handle: AppHandle, server_origin: String) -> Result<(), Error> {
  tokens::logout(&app_handle, &parse_origin(&server_origin)?).await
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
  tokens::request(&app_handle, &origin, &method, &route, body.as_ref()).await
}

#[tauri::command]
pub fn sync_take_pending_join() -> Option<SyncJoinLink> {
  links::take_pending_join()
}
