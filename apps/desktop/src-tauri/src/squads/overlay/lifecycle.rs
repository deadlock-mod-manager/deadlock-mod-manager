//! When overlays go: none outlives the game session it was built for.

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{OnceLock, TryLockError};

use tauri::Manager;

use super::files::{
  Removal, is_symlink, overlay_path, pending_path, profile_addons, remove_overlay, sweep_work,
};
use super::log_gate::{
  GUARD_FAILURE_LOGGED, PATH_FAILURE_LOGGED, REMOVAL, forget_logged, log_outcome, take_failure_log,
};
use super::probe::in_use;
use super::record::{RECORD_FILE, Record};
use super::{
  OVERLAY_LOCK, SquadsOverlayMap, SquadsOverlayOutcome, SquadsOverlayStatus, build, lock,
};
use crate::app_runtime::AppHandle;
use crate::commands::state::{MANAGER, game_path, mods_store_path};
use crate::errors::Error;
use crate::mod_manager::shard::{is_profile_folder, mounted_profile};

static RECORD_PATH: OnceLock<PathBuf> = OnceLock::new();

/// Whether the overlays left by an earlier run were swept since DMM started.
static SWEPT_AT_STARTUP: AtomicBool = AtomicBool::new(false);

/// Where DMM keeps its record of the overlays. Called once from `setup()`.
pub(crate) fn init(app: &AppHandle) -> Result<(), Error> {
  let path = app.path().app_data_dir()?.join(RECORD_FILE);
  // A second call keeps the first path, which is the same.
  let _ = RECORD_PATH.set(path);
  Ok(())
}

pub(super) fn record_path() -> Result<PathBuf, Error> {
  RECORD_PATH
    .get()
    .cloned()
    .ok_or_else(|| Error::BackgroundTaskFailed("Squads overlays are not set up yet".into()))
}

pub(super) async fn blocking<T: Send + 'static>(
  task: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, Error> {
  tauri::async_runtime::spawn_blocking(task)
    .await
    .map_err(|error| Error::BackgroundTaskFailed(format!("Squads overlay task failed: {error}")))?
}

pub(super) struct MountedGame {
  pub(super) game_path: PathBuf,
  pub(super) running: bool,
  /// `None` when the game did not mount the default profile or a `profile_*` folder.
  pub(super) profile: Option<Option<String>>,
  pub(super) store: PathBuf,
}

pub(super) fn mounted_game() -> Result<MountedGame, Error> {
  let mut manager = MANAGER
    .lock()
    .map_err(|_| Error::BackgroundTaskFailed("Mod manager lock poisoned".into()))?;
  let game_path = manager
    .get_steam_manager()
    .get_game_path()
    .cloned()
    .ok_or(Error::GamePathNotSet)?;
  let running = manager.is_game_running()?;
  let markers = manager
    .get_config_manager()
    .marker_addons_paths(&game_path)?;
  Ok(MountedGame {
    store: manager.get_mods_store_path()?,
    profile: mounted_profile(&markers),
    game_path,
    running,
  })
}

pub(super) fn remove_all(
  game_path: &Path,
  record_path: &Path,
) -> Result<SquadsOverlayOutcome, Error> {
  let _lock = lock();
  remove_all_locked(game_path, record_path)
}

/// The map overlay paths of every profile that the record lacks but whose file
/// carries DMM's marker: left by a record that was lost or unreadable.
fn unrecorded_overlays(game_path: &Path, record: &Record) -> Vec<(SquadsOverlayMap, PathBuf)> {
  let mut profiles = vec![None];
  if let Some(Ok(entries)) = profile_addons(game_path, None).map(fs::read_dir) {
    profiles.extend(
      entries
        .flatten()
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| is_profile_folder(name))
        .map(Some),
    );
  }
  let mut found = Vec::new();
  for profile in &profiles {
    for map in SquadsOverlayMap::ALL {
      if let Some(path) = overlay_path(game_path, profile.as_deref(), map)
        && !record.is_recorded(&path)
        && !is_symlink(&path)
        && path.is_file()
        && build::has_marker(&path)
      {
        found.push((map, path));
      }
    }
  }
  found
}

pub(super) fn remove_all_locked(
  game_path: &Path,
  record_path: &Path,
) -> Result<SquadsOverlayOutcome, Error> {
  let mut record = Record::load(record_path)?;
  let loaded = record.clone();
  for (map, path) in unrecorded_overlays(game_path, &record) {
    log::warn!(
      "Squads overlay {} is not in the record; removing it by its marker",
      path.display()
    );
    record.map(map).installed.insert(path, None);
  }
  let (mut removed, mut deferred) = (false, false);
  let mut first_error = None;
  let mut warn_failures = None;
  for (map, path, built) in record.overlays() {
    match remove_overlay(game_path, &path, built.as_ref()) {
      Ok(Removal::InUse) => deferred = true,
      Ok(Removal::Removed) => {
        removed = true;
        record.map(map).installed.insert(path, None);
      }
      Ok(Removal::Absent) => {
        record.map(map).installed.insert(path, None);
      }
      Err(error) => {
        if *warn_failures.get_or_insert_with(|| take_failure_log(&PATH_FAILURE_LOGGED)) {
          log::warn!(
            "Could not remove Squads overlay {}: {error}",
            path.display()
          );
        }
        first_error.get_or_insert(error);
      }
    }
  }
  for state in record.maps.values_mut() {
    state.pending = None;
    state.last_failure = None;
  }
  for map in SquadsOverlayMap::ALL {
    match fs::remove_file(pending_path(record_path, map)) {
      Err(error) if error.kind() != ErrorKind::NotFound => {
        log::warn!("Could not delete a built Squads overlay: {error}");
      }
      _ => {}
    }
  }
  sweep_work(record_path);
  if record != loaded {
    record.save(record_path)?;
  }
  if let Some(error) = first_error {
    return Err(error);
  }
  if deferred {
    log_outcome(REMOVAL, "deferred: the game holds an overlay");
    return Ok(SquadsOverlayOutcome::Deferred);
  }
  for map in SquadsOverlayMap::ALL {
    forget_logged(map.file_name());
  }
  forget_logged(REMOVAL);
  Ok(if removed {
    log::info!("Squads overlays removed");
    SquadsOverlayOutcome::Removed
  } else {
    SquadsOverlayOutcome::Unchanged
  })
}

pub(super) fn status(game_path: &Path, record_path: &Path) -> Result<SquadsOverlayStatus, Error> {
  let _lock = lock();
  let mut record = Record::load(record_path)?;
  let loaded = record.clone();
  let (mut installed, mut stale, mut loaded_by_game) = (false, false, Vec::new());
  for (map, path, built) in loaded.overlays() {
    if !path.is_file() {
      continue;
    }
    installed = true;
    if let Some(built) = &built
      && fs::metadata(&path).is_ok_and(|metadata| metadata.len() == built.size)
      && in_use(&path)
    {
      loaded_by_game.push(map);
    }
    let current = record.file_sha256(&super::files::original_map(game_path, map))?;
    stale |= built
      .as_ref()
      .is_none_or(|built| built.original_sha256 != current);
  }
  if record != loaded {
    record.save(record_path)?;
  }
  Ok(SquadsOverlayStatus {
    installed,
    stale,
    loaded_by_game,
  })
}

/// Removes every overlay DMM wrote, in any profile: when the feature is turned
/// off or the player leaves Squads.
pub(crate) async fn remove_all_overlays() -> Result<SquadsOverlayOutcome, Error> {
  let record = record_path()?;
  let game_path = game_path()?;
  blocking(move || remove_all(&game_path, &record)).await
}

pub(crate) async fn status_of_overlays() -> Result<SquadsOverlayStatus, Error> {
  let record = record_path()?;
  let game_path = game_path()?;
  blocking(move || status(&game_path, &record)).await
}

/// Removes every overlay for the matchmaking guard, on its own thread. True
/// once none is left; a file the game holds or a failed delete is retried.
pub(crate) fn remove_for_guard(game_path: &Path) -> bool {
  match record_path().and_then(|record| remove_all(game_path, &record)) {
    Ok(SquadsOverlayOutcome::Removed) => {
      log::info!("Squads overlays removed for the matchmaking guard");
      true
    }
    Ok(SquadsOverlayOutcome::Deferred) => false,
    Ok(_) => true,
    Err(error) => {
      if take_failure_log(&GUARD_FAILURE_LOGGED) {
        log::warn!("The matchmaking guard could not remove the Squads overlays: {error}");
      }
      false
    }
  }
}

/// Removes every overlay of the configured game, logging the outcome; `occasion`
/// completes "Removed Squads overlays ...". Never fails its caller.
fn remove_logged(occasion: &str) {
  match record_path().and_then(|record| remove_all(&game_path()?, &record)) {
    Ok(SquadsOverlayOutcome::Removed) => log::info!("Removed Squads overlays {occasion}"),
    Ok(SquadsOverlayOutcome::Deferred) => {
      log::warn!("A Squads overlay is in use by the game and stays until it closes");
    }
    Ok(_) => {}
    Err(error) => log::warn!("Could not remove Squads overlays {occasion}: {error}"),
  }
}

/// Removes the overlays once the game has exited; they were for that session.
pub(crate) fn remove_after_game_exit() {
  remove_logged("after the game closed");
}

/// Removes the overlays before the active profile changes: they belong to the
/// profile the game ran with.
pub(crate) fn remove_for_profile_switch() {
  remove_logged("for a profile switch");
}

/// Removes overlays an earlier run left, once per app run, as soon as the game
/// path is known. A running game keeps them: they are that session's. Runs on
/// its own thread, so callers may hold the mod manager.
pub(crate) fn sweep_leftovers_once() {
  if SWEPT_AT_STARTUP.swap(true, Ordering::Relaxed) {
    return;
  }
  tauri::async_runtime::spawn_blocking(|| {
    if let Ok(store) = mods_store_path() {
      crate::squads::bench::remove_leftover(&store);
    }
    // A failed check keeps them: removing a running session's skins is worse.
    let running = MANAGER
      .lock()
      .ok()
      .and_then(|mut manager| manager.is_game_running().ok())
      .unwrap_or(true);
    if !running {
      remove_logged("an earlier run left");
    }
  });
}

/// Overlays are for the session they were built in: none may reach a new
/// launch, modded or vanilla. A launch while the game runs only focuses it, so
/// that session keeps its overlays. A removal that fails is logged and never
/// stops the launch.
pub(crate) async fn remove_before_launch() {
  let (Ok(record), Ok(game_path)) = (record_path(), game_path()) else {
    return;
  };
  // A failed check still removes: an overlay the game holds is left anyway.
  let running = MANAGER
    .lock()
    .ok()
    .and_then(|mut manager| manager.is_game_running().ok())
    .unwrap_or(false);
  let removal = blocking(move || {
    sweep_before_launch(&game_path, &record, running);
    Ok(())
  });
  if let Err(error) = removal.await {
    log::warn!("Could not remove Squads overlays before launch; launching anyway: {error}");
  }
}

pub(super) fn sweep_before_launch(game_path: &Path, record_path: &Path, game_running: bool) {
  if game_running {
    log::info!("The game is running; its Squads overlays stay for this session");
    return;
  }
  match remove_all(game_path, record_path) {
    Ok(SquadsOverlayOutcome::Deferred) => {
      log::warn!("A Squads overlay is in use by the game and stays until it closes");
    }
    Ok(SquadsOverlayOutcome::Removed) => log::info!("Removed Squads overlays before launch"),
    Ok(_) => {}
    Err(error) => {
      log::warn!("Could not remove Squads overlays before launch; launching anyway: {error}");
    }
  }
}

/// What the log tells the player when DMM closes with overlays the game holds.
const LEFT_IN_GAME: &str = "Next-match skins are still in the game folder; open DMM after \
                            closing the game to remove them";

/// Removes every overlay as DMM exits, so none reaches a launch from Steam. One
/// the game holds stays recorded for the next start to remove. Gives up rather
/// than wait on a running overlay operation or the mod manager.
pub(crate) fn remove_on_exit() {
  let Ok(record) = record_path() else {
    return;
  };
  let game_path = MANAGER
    .try_lock()
    .ok()
    .and_then(|manager| manager.get_steam_manager().get_game_path().cloned());
  let lock = match OVERLAY_LOCK.try_lock() {
    Ok(guard) => Some(guard),
    Err(TryLockError::Poisoned(poisoned)) => Some(poisoned.into_inner()),
    Err(TryLockError::WouldBlock) => None,
  };
  let (Some(game_path), Some(_lock)) = (game_path, lock) else {
    if record.is_file() {
      log::warn!("Squads overlays were busy as DMM closed. {LEFT_IN_GAME}");
    }
    return;
  };
  match remove_all_locked(&game_path, &record) {
    Ok(SquadsOverlayOutcome::Deferred) => log::warn!("{LEFT_IN_GAME}"),
    Ok(SquadsOverlayOutcome::Removed) => log::info!("Removed Squads overlays as DMM closed"),
    Ok(_) => {}
    Err(error) => {
      log::warn!("Could not remove Squads overlays as DMM closed ({error}). {LEFT_IN_GAME}")
    }
  }
}
