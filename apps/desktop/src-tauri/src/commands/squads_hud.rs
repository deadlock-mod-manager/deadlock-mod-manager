use std::path::PathBuf;

use crate::app_runtime::AppHandle;
use crate::errors::Error;
use crate::mod_manager::{ModManager, mods_store};
use crate::squads_hud::{self, SQUADS_HUD_FILE, SquadsHudCheck};

use super::state::MANAGER;

/// Where the game's HUD layout is cached between launches.
const LAYOUT_CACHE_FILE: &str = "squads-hud-layout.json";

/// The HUD's file in the mods store, inside the folder of mod `mod_id`.
fn library_copy(app_handle: &AppHandle, mod_id: &str) -> Result<PathBuf, Error> {
  ModManager::ensure_safe_mod_id(mod_id)?;
  Ok(
    mods_store::dir(app_handle)?
      .join(mod_id)
      .join("files")
      .join(SQUADS_HUD_FILE),
  )
}

/// Writes the bundled icon HUD into the `files` folder of mod `mod_id` in the
/// mods store. The renderer then adds it to the library like any local VPK.
#[tauri::command]
pub async fn write_squads_hud(app_handle: AppHandle, mod_id: String) -> Result<(), Error> {
  squads_hud::write_library_copy(&library_copy(&app_handle, &mod_id)?)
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
  let cache_file =
    crate::runtime_environment::app_local_data_dir(&app_handle)?.join(LAYOUT_CACHE_FILE);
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
      &cache_file,
      library_copy.as_deref(),
      profile.as_ref(),
      mod_id.as_deref(),
    )
  })
  .await
  .map_err(|error| Error::BackgroundTaskFailed(error.to_string()))
}
