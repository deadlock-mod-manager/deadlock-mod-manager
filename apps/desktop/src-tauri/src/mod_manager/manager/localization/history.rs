use crate::errors::Error;
use crate::mod_manager::vdata_history::VdataHistoryIndex;
use sha2::{Digest, Sha256};
use std::{
  fs,
  path::{Path, PathBuf},
  sync::Mutex,
};

static HISTORY_LOCK: Mutex<()> = Mutex::new(());

/// The install's observed game data file, keyed by the citadel path. None when
/// the platform has no cache folder; loads are then empty and saves skipped.
pub(super) fn path(citadel: &Path) -> Option<PathBuf> {
  let installation = hex::encode(Sha256::digest(citadel.as_os_str().as_encoded_bytes()));
  crate::runtime_environment::app_cache_dir("dev.stormix.deadlock-mod-manager").map(|root| {
    root
      .join("compatibility")
      .join(installation)
      .join("vdata-history.bin")
  })
}

fn read_bytes(path: &Path) -> std::io::Result<Vec<u8>> {
  let mut out = Vec::new();
  crate::mod_manager::fs_retry::retry_file_operation(
    "read observed compatibility history",
    &path.display().to_string(),
    || {
      out = fs::read(path)?;
      Ok(())
    },
  )?;
  Ok(out)
}

pub(super) fn load(path: Option<&Path>) -> VdataHistoryIndex {
  let Some(path) = path else {
    return VdataHistoryIndex::default();
  };
  let _guard = HISTORY_LOCK
    .lock()
    .unwrap_or_else(|error| error.into_inner());
  match read_bytes(path) {
    Ok(bytes) => VdataHistoryIndex::from_bytes(&bytes).unwrap_or_else(|error| {
      log::warn!("Removing unreadable observed compatibility history: {error}");
      let _ = fs::remove_file(path);
      VdataHistoryIndex::default()
    }),
    Err(error) => {
      if error.kind() != std::io::ErrorKind::NotFound {
        log::warn!("Could not read observed compatibility history: {error}");
      }
      VdataHistoryIndex::default()
    }
  }
}

pub(super) fn digest(path: Option<&Path>) -> Option<String> {
  let path = path?;
  let _guard = HISTORY_LOCK
    .lock()
    .unwrap_or_else(|error| error.into_inner());
  match read_bytes(path) {
    Ok(bytes) => Some(hex::encode(Sha256::digest(bytes))),
    Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
    Err(error) => {
      log::warn!("Could not digest observed compatibility history: {error}");
      None
    }
  }
}

pub(super) fn version(citadel: &Path) -> Option<u32> {
  fs::read_to_string(citadel.join("steam.inf"))
    .ok()?
    .lines()
    .find_map(|line| {
      line
        .trim()
        .strip_prefix("ClientVersion=")
        .and_then(|version| version.trim().parse().ok())
    })
}

/// Reloads the latest on-disk observed history under `HISTORY_LOCK`, merges
/// `history` into it so concurrent learners cannot clobber each other, writes
/// atomically, and returns the SHA-256 hex digest of the persisted bytes.
pub(super) fn save_merged(path: &Path, history: &VdataHistoryIndex) -> Result<String, Error> {
  let _guard = HISTORY_LOCK
    .lock()
    .unwrap_or_else(|error| error.into_inner());
  let mut merged = match read_bytes(path) {
    Ok(bytes) => VdataHistoryIndex::from_bytes(&bytes).unwrap_or_default(),
    Err(error) if error.kind() == std::io::ErrorKind::NotFound => VdataHistoryIndex::default(),
    Err(error) => {
      return Err(Error::io_context(
        "read observed compatibility history",
        path,
        error,
      ));
    }
  };
  merged.merge_from(history);
  let bytes = merged.to_bytes().map_err(Error::ModInvalid)?;
  let hash = hex::encode(Sha256::digest(&bytes));
  crate::mod_manager::atomic_file::write_bytes(path, &bytes)?;
  Ok(hash)
}

#[cfg(test)]
mod tests {
  use super::*;
  use vpkmanager::source2::kv3::Value as Kv3Value;

  #[test]
  fn load_removes_corrupt_history_and_save_merged_preserves_concurrent_tables() {
    let temp = tempfile::tempdir().unwrap();
    let history_path = temp.path().join("vdata-history.bin");
    fs::write(&history_path, b"corrupt-bytes").unwrap();
    let loaded = load(Some(&history_path));
    assert!(loaded.to_bytes().unwrap().len() >= 4);
    assert!(!history_path.exists());

    let mut first = VdataHistoryIndex::default();
    let heroes_root = Kv3Value::Object(vec![(
      "hero_atlas".into(),
      Kv3Value::Object(vec![(
        "m_strModelName".into(),
        Kv3Value::String("models/heroes/atlas.vmdl".into()),
      )]),
    )]);
    first
      .record("scripts/heroes.vdata_c", 100, &heroes_root)
      .unwrap();
    let hash_a = save_merged(&history_path, &first).unwrap();
    assert_eq!(digest(Some(&history_path)), Some(hash_a));

    // A second concurrent learner starts from empty and learns a different table.
    let mut second = VdataHistoryIndex::default();
    let abilities_root = Kv3Value::Object(vec![(
      "ability_punch".into(),
      Kv3Value::Object(vec![(
        "m_strAbilityImage".into(),
        Kv3Value::String("icons/punch.png".into()),
      )]),
    )]);
    second
      .record("scripts/abilities.vdata_c", 100, &abilities_root)
      .unwrap();
    let hash_b = save_merged(&history_path, &second).unwrap();
    assert_eq!(digest(Some(&history_path)), Some(hash_b));

    let reloaded = load(Some(&history_path));
    assert!(reloaded.observed_string_field(
      "scripts/heroes.vdata_c",
      "hero_atlas",
      "m_strModelName",
      "models/heroes/atlas.vmdl",
    ));
    assert!(reloaded.observed_string_field(
      "scripts/abilities.vdata_c",
      "ability_punch",
      "m_strAbilityImage",
      "icons/punch.png",
    ));
  }
}
