//! Game- and app-directory lookups the Foundry needs, resolved through the mod
//! manager's existing Steam detection rather than a Foundry-specific search.

use std::path::{Path, PathBuf};
use std::sync::MutexGuard;

use crate::commands::state::MANAGER;
use crate::errors::Error;
use crate::mod_manager::ModManager;

/// The base game's `pak01_dir.vpk`, or `None` when Deadlock isn't installed.
/// Every default-hero and fallback asset lookup goes through this archive.
pub(crate) fn base_game_vpk_path() -> Result<Option<PathBuf>, Error> {
  Ok(base_game_vpk_in(&mut *lock_manager()?))
}

/// [`base_game_vpk_path`] for a caller that already holds the manager.
pub(crate) fn base_game_vpk_in(manager: &mut ModManager) -> Option<PathBuf> {
  game_pak(manager, "citadel")
}

/// The engine's own `core/pak01_dir.vpk`, which holds the generic particle
/// materials (`materials/particle/...`) Deadlock's effects draw with.
pub(crate) fn core_vpk_path() -> Result<Option<PathBuf>, Error> {
  Ok(game_pak(&mut *lock_manager()?, "core"))
}

fn lock_manager() -> Result<MutexGuard<'static, ModManager>, Error> {
  MANAGER
    .lock()
    .map_err(|e| Error::InvalidInput(format!("manager lock poisoned: {e}")))
}

fn game_pak(manager: &mut ModManager, content: &str) -> Option<PathBuf> {
  let game_path = manager
    .get_steam_manager()
    .get_game_path()
    .cloned()
    .or_else(|| manager.find_game().ok())?;
  let pak_path = game_path.join("game").join(content).join("pak01_dir.vpk");
  pak_path.exists().then_some(pak_path)
}

/// `<app_local_data>/foundry`: the root every editable skin workspace lives
/// under. Created lazily by the workspace module on first use.
pub(crate) fn foundry_workspace_root() -> Result<PathBuf, Error> {
  let manager = MANAGER
    .lock()
    .map_err(|e| Error::InvalidInput(format!("manager lock poisoned: {e}")))?;
  Ok(manager.get_app_local_data_path()?.join("foundry"))
}

/// Compare two paths by their canonical form, falling back to a literal compare
/// when a path can't be canonicalized (it may not exist yet).
pub(crate) fn paths_equal(left: &Path, right: &Path) -> bool {
  let left = std::fs::canonicalize(left).unwrap_or_else(|_| left.to_path_buf());
  let right = std::fs::canonicalize(right).unwrap_or_else(|_| right.to_path_buf());
  left == right
}
