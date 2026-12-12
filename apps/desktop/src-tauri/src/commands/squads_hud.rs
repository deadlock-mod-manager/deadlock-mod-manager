use std::path::PathBuf;

use crate::app_runtime::AppHandle;
use crate::errors::Error;
use crate::mod_manager::mods_store;
use crate::squads::hud::{self as squads_hud, SQUADS_HUD_FILE, SquadsHudCheck};

use super::state::MANAGER;

/// The HUD's file in the mods store, inside the folder of mod `mod_id`.
fn library_copy(app_handle: &AppHandle, mod_id: &str) -> Result<PathBuf, Error> {
  mods_store::library_file(app_handle, mod_id, SQUADS_HUD_FILE)
}

/// Builds the icon HUD in the mods store for import as a local VPK.
#[tauri::command]
pub async fn write_squads_hud(app_handle: AppHandle, mod_id: String) -> Result<(), Error> {
  let destination = library_copy(&app_handle, &mod_id)?;
  let pak01 = MANAGER
    .lock()
    .unwrap()
    .get_steam_manager()
    .get_game_path()
    .map(|path| squads_hud::game_pak01(path))
    .ok_or(Error::GamePathNotSet)?;
  tauri::async_runtime::spawn_blocking(move || squads_hud::write_library_copy(&pak01, &destination))
    .await
    .map_err(|error| Error::BackgroundTaskFailed(error.to_string()))?
}

/// Whether the icon HUD may be mounted for a launch of `profile_folder`, and
/// which of the profile's mods replace the HUD layout. `mod_id` is the HUD's
/// mod in that profile's library, if it has one.
#[tauri::command]
pub async fn check_squads_hud(
  app_handle: AppHandle,
  profile_folder: Option<String>,
  mod_id: Option<String>,
) -> Result<SquadsHudCheck, Error> {
  let library_copy = mod_id
    .as_deref()
    .map(|id| library_copy(&app_handle, id))
    .transpose()?;
  let (game_path, profile) = {
    let manager = MANAGER.lock().unwrap();
    (
      manager.get_steam_manager().get_game_path().cloned(),
      manager.get_addons_path(profile_folder.as_deref()).ok(),
    )
  };
  // The first read after a game update parses pak01's whole directory.
  tauri::async_runtime::spawn_blocking(move || {
    squads_hud::check(
      game_path.as_deref().map(squads_hud::game_pak01).as_deref(),
      library_copy.as_deref(),
      profile.as_ref(),
      mod_id.as_deref(),
    )
  })
  .await
  .map_err(|error| Error::BackgroundTaskFailed(error.to_string()))
}
