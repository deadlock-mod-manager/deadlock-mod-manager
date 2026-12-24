//! Remembers the inputs whose repair plan ended in a review. That outcome
//! leaves no receipt, so without this every background refresh would build the
//! same plan again.

use super::receipt::{self, REPAIR_REVISION};
use super::{LocalizationOverlayPlanKey, input_fingerprint, review};
use crate::errors::Error;
use sha2::{Digest, Sha256};
use std::{
  fs,
  path::{Path, PathBuf},
};

const PENDING_NAME: &str = "compatibility-pending.txt";

pub(super) fn path(overlay: &Path) -> PathBuf {
  overlay.with_file_name(PENDING_NAME)
}

/// The saved review is part of the contents, so any review saved later, also by
/// an app version that doesn't know this file, allows the build again.
fn contents(key: &LocalizationOverlayPlanKey) -> Result<String, Error> {
  let review = match fs::read(review::path(&key.output_path)) {
    Ok(bytes) => hex::encode(Sha256::digest(bytes)),
    Err(error) if error.kind() == std::io::ErrorKind::NotFound => "none".to_owned(),
    Err(error) => return Err(error.into()),
  };
  Ok(format!(
    "{REPAIR_REVISION}\n{}\n{}\n{review}",
    env!("CARGO_PKG_VERSION"),
    input_fingerprint(key)?
  ))
}

/// `key` must be the plan's key after the build, so it includes anything the
/// build learned about the game.
pub(super) fn save(key: &LocalizationOverlayPlanKey) -> Result<(), Error> {
  crate::mod_manager::atomic_file::write_bytes(&path(&key.output_path), contents(key)?.as_bytes())
}

/// A package left from other inputs still has to be removed, so its presence
/// calls for a refresh. An unreadable file only costs another build.
pub(super) fn is_current(key: &LocalizationOverlayPlanKey) -> bool {
  !key.output_path.exists()
    && !receipt::path(&key.output_path).exists()
    && contents(key).is_ok_and(|expected| {
      fs::read(path(&key.output_path)).is_ok_and(|saved| saved == expected.as_bytes())
    })
}

pub(super) fn remove(overlay: &Path) -> std::io::Result<()> {
  match fs::remove_file(path(overlay)) {
    Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error),
    _ => Ok(()),
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn an_app_or_repair_update_builds_the_plan_again() {
    let temp = tempfile::tempdir().unwrap();
    let key = LocalizationOverlayPlanKey {
      output_path: temp.path().join("overlay_dir.vpk"),
      input_warnings: Vec::new(),
      unmanaged_vpks: Vec::new(),
      history_digest: None,
      compatibility_mod_ids: Default::default(),
      base_game: Vec::new(),
      mods: Vec::new(),
    };
    save(&key).unwrap();
    assert!(is_current(&key));
    let version = env!("CARGO_PKG_VERSION");
    let fingerprint = input_fingerprint(&key).unwrap();
    for (revision, version) in [(REPAIR_REVISION - 1, version), (REPAIR_REVISION, "0.0.0")] {
      let saved = format!("{revision}\n{version}\n{fingerprint}\nnone");
      fs::write(path(&key.output_path), saved).unwrap();
      assert!(!is_current(&key));
    }
  }
}
