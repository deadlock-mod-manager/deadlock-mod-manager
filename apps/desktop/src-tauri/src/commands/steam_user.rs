use std::path::PathBuf;

use crate::errors::Error;
use crate::steam_user::{self, SteamAccountDto, SteamFriendDto};

fn located_steam(purpose: &str) -> Option<PathBuf> {
  super::state::steam_path()
    .inspect_err(|e| log::warn!("cannot locate Steam for {purpose}: {e}"))
    .ok()
}

/// Remembered Steam accounts, the one currently signed in first. Read-only: no
/// credentials are touched, so this needs no consent gate.
///
/// Locating Steam and stat-ing every account's userdata is filesystem work, so it
/// runs on the blocking pool instead of a runtime thread.
#[tauri::command]
pub async fn get_steam_accounts() -> Result<Vec<SteamAccountDto>, Error> {
  if crate::runtime_environment::is_e2e_active() {
    return Ok(Vec::new());
  }
  let accounts = tauri::async_runtime::spawn_blocking(|| {
    located_steam("account detection")
      .map(|steam| steam_user::list_accounts_in(&steam))
      .unwrap_or_default()
  })
  .await
  .unwrap_or_else(|e| {
    log::warn!("steam account detection task failed: {e}");
    Vec::new()
  });
  Ok(accounts)
}

/// People in the local friends cache of the account `steam_id64`, read-only and
/// sorted by name. Empty when Steam or the file cannot be read.
#[tauri::command]
pub async fn get_steam_friends(steam_id64: String) -> Result<Vec<SteamFriendDto>, Error> {
  let steam_id64 = steam_id64
    .parse::<u64>()
    .map_err(|_| Error::InvalidInput("steam_id64 must be a SteamID64".to_owned()))?;
  if crate::runtime_environment::is_e2e_active() {
    return Ok(Vec::new());
  }
  let friends = tauri::async_runtime::spawn_blocking(move || {
    located_steam("the friends list")
      .map(|steam| steam_user::list_friends_in(&steam, steam_id64))
      .unwrap_or_default()
  })
  .await
  .unwrap_or_else(|e| {
    log::warn!("steam friends task failed: {e}");
    Vec::new()
  });
  Ok(friends)
}
