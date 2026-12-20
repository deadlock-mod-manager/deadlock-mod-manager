//! The only paths an overlay is written to, read from or deleted at, and the
//! file operations that keep to them.

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use super::SquadsOverlayMap;
use super::build;
use super::probe::in_use;
use super::record::BuiltOverlay;
use crate::errors::Error;
use crate::mod_manager::ModManager;
use crate::mod_manager::shard::is_profile_folder;

pub(super) const OVERLAY_DIR: &str = "maps";
/// Not a `.vpk` name, so the addons watcher only sees the final rename.
pub(super) const TEMP_FILE: &str = ".dmm-squads-overlay.tmp";
/// Beside the record, outside the game folder: builds unpack there.
const WORK_DIR: &str = "squads-overlay-work";
pub(super) const WORK_PREFIX: &str = "build-";
/// A built overlay waiting for its destination, beside the build folders.
const PENDING_PREFIX: &str = "pending-";

/// The addons folder of the default profile (`None`) or of a `profile_*` folder.
pub(super) fn profile_addons(game_path: &Path, profile: Option<&str>) -> Option<PathBuf> {
  if profile.is_some_and(|folder| !is_profile_folder(folder)) {
    return None;
  }
  ModManager::profile_addons_dir(game_path, profile).ok()
}

/// The only place an overlay is ever written.
pub(super) fn overlay_path(
  game_path: &Path,
  profile: Option<&str>,
  map: SquadsOverlayMap,
) -> Option<PathBuf> {
  Some(
    profile_addons(game_path, profile)?
      .join(OVERLAY_DIR)
      .join(map.file_name()),
  )
}

pub(super) fn original_map(game_path: &Path, map: SquadsOverlayMap) -> PathBuf {
  game_path
    .join("game")
    .join("citadel")
    .join("maps")
    .join(map.file_name())
}

/// Whether `path` is exactly an overlay path of some profile of `game_path`.
pub(super) fn is_overlay_path(game_path: &Path, path: &Path) -> bool {
  let Some(map) = SquadsOverlayMap::of_path(path) else {
    return false;
  };
  let profiled = path
    .parent()
    .and_then(Path::parent)
    .and_then(Path::file_name)
    .and_then(|name| name.to_str())
    .and_then(|name| overlay_path(game_path, Some(name), map));
  overlay_path(game_path, None, map).as_deref() == Some(path) || profiled.as_deref() == Some(path)
}

pub(super) fn is_symlink(path: &Path) -> bool {
  fs::symlink_metadata(path).is_ok_and(|metadata| metadata.file_type().is_symlink())
}

/// A failed open, rename or delete because another process holds the file.
pub(super) fn is_sharing_violation(error: &std::io::Error) -> bool {
  const ERROR_SHARING_VIOLATION: i32 = 32;
  const ERROR_LOCK_VIOLATION: i32 = 33;
  const ERROR_USER_MAPPED_FILE: i32 = 1224;
  cfg!(windows)
    && matches!(
      error.raw_os_error(),
      Some(ERROR_SHARING_VIOLATION | ERROR_LOCK_VIOLATION | ERROR_USER_MAPPED_FILE)
    )
}

pub(super) enum Removal {
  Removed,
  Absent,
  InUse,
}

/// Whether the map overlay at `path` is DMM's: it carries the marker, or it
/// is a recorded overlay from before the marker, matched by size.
pub(super) fn owns_map(path: &Path, recorded: Option<&BuiltOverlay>) -> bool {
  build::has_marker(path)
    || recorded
      .is_some_and(|built| fs::metadata(path).is_ok_and(|metadata| metadata.len() == built.size))
}

/// Removes the overlay at `path` when it is DMM's; any other file there is
/// left alone.
pub(super) fn remove_overlay(
  game_path: &Path,
  path: &Path,
  recorded: Option<&BuiltOverlay>,
) -> Result<Removal, Error> {
  let Some(dir) = path.parent().filter(|_| is_overlay_path(game_path, path)) else {
    log::warn!("Squads overlay record names a path outside the overlay folders; leaving it");
    return Ok(Removal::Absent);
  };
  if is_symlink(dir) || is_symlink(path) {
    log::warn!(
      "Squads overlay folder {} is a link; leaving it",
      dir.display()
    );
    return Ok(Removal::Absent);
  }
  if path.exists() && !owns_map(path, recorded) {
    log::warn!("{} is not a file DMM wrote; leaving it", path.display());
    return Ok(Removal::Absent);
  }
  if in_use(path) {
    return Ok(Removal::InUse);
  }
  let removal = match fs::remove_file(path) {
    Ok(()) => Removal::Removed,
    Err(error) if error.kind() == ErrorKind::NotFound => Removal::Absent,
    Err(error) if is_sharing_violation(&error) || in_use(path) => return Ok(Removal::InUse),
    Err(error) => return Err(error.into()),
  };
  let _ = fs::remove_file(dir.join(TEMP_FILE));
  // Leaves the `maps` folder alone unless it is empty.
  let _ = fs::remove_dir(dir);
  Ok(removal)
}

/// Copies `built` over `destination` through a temp file in the same folder.
/// Returns false when the game opened the destination in the meantime.
pub(super) fn install(built: &Path, destination: &Path) -> Result<bool, Error> {
  let dir = destination
    .parent()
    .ok_or_else(|| Error::InvalidInput(format!("{} has no folder", destination.display())))?;
  if is_symlink(dir) {
    return Err(Error::UnauthorizedPath(dir.display().to_string()));
  }
  fs::create_dir_all(dir)?;
  let temp = dir.join(TEMP_FILE);
  // Removed, then created new: a link planted at the temp name is never followed.
  match fs::remove_file(&temp) {
    Err(error) if error.kind() != ErrorKind::NotFound => return Err(error.into()),
    _ => {}
  }
  let copied = fs::OpenOptions::new()
    .write(true)
    .create_new(true)
    .open(&temp)
    .and_then(|mut file| {
      std::io::copy(&mut fs::File::open(built)?, &mut file)?;
      // On disk before the rename makes it the game's file.
      file.sync_all()
    });
  if let Err(error) = copied {
    let _ = fs::remove_file(&temp);
    return Err(error.into());
  }
  // The game may have opened the file since the first probe, and a rename
  // succeeds over a reader that shares delete access.
  if in_use(destination) {
    let _ = fs::remove_file(&temp);
    return Ok(false);
  }
  match fs::rename(&temp, destination) {
    Ok(()) => Ok(true),
    Err(error) => {
      let _ = fs::remove_file(&temp);
      if is_sharing_violation(&error) || in_use(destination) {
        Ok(false)
      } else {
        Err(error.into())
      }
    }
  }
}

pub(super) fn work_root(record_path: &Path) -> PathBuf {
  record_path.with_file_name(WORK_DIR)
}

pub(super) fn pending_path(record_path: &Path, map: SquadsOverlayMap) -> PathBuf {
  work_root(record_path).join(format!("{PENDING_PREFIX}{}", map.file_name()))
}

/// Deletes build folders a crash left behind. Callers hold the lock, so no
/// build is running.
pub(super) fn sweep_work(record_path: &Path) {
  let Ok(entries) = fs::read_dir(work_root(record_path)) else {
    return;
  };
  for entry in entries.flatten() {
    if !entry.file_name().to_string_lossy().starts_with(WORK_PREFIX) {
      continue;
    }
    let removed = if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
      fs::remove_dir_all(entry.path())
    } else {
      fs::remove_file(entry.path())
    };
    if let Err(error) = removed {
      log::warn!("Could not delete an old Squads overlay build file: {error}");
    }
  }
}
