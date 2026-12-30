use std::{fs, io::Write, path::Path};

use super::{CONFIG_FILE, Error, skin_set_mod_id};

const PREVIOUS: &str = "local-skinsets-previous";

pub(super) fn write(path: &Path, bytes: &[u8]) -> Result<(), Error> {
  let mut file = fs::File::create(path)?;
  file.write_all(bytes)?;
  file.sync_all()?;
  Ok(())
}

// STORE_WRITE serializes publication, recovery and deletion. Until the second
// rename succeeds, the previous directory is the complete, recoverable set.
pub(super) fn recover(store: &Path) -> Result<(), Error> {
  let backups = store.join(PREVIOUS);
  if !backups.try_exists()? {
    return Ok(());
  }
  for entry in fs::read_dir(backups)? {
    let entry = entry?;
    let previous = entry.path();
    let id = entry.file_name();
    let Some(id) = id.to_str() else { continue };
    if !entry.file_type()?.is_dir() || !previous.join(CONFIG_FILE).try_exists()? {
      continue;
    }
    let live = store.join(skin_set_mod_id(id)?);
    if live.try_exists()? {
      // Retire the backup before recursive cleanup so a partial cleanup cannot be restored.
      let retired = tempfile::tempdir_in(store)?;
      fs::rename(previous, retired.path().join("old"))?;
    } else {
      fs::rename(previous, live)?;
    }
  }
  Ok(())
}

pub(super) fn publish(store: &Path, id: &str, prepared: &Path) -> Result<(), Error> {
  let live = store.join(skin_set_mod_id(id)?);
  let previous = store.join(PREVIOUS).join(id);
  let replacing = live.try_exists()?;
  if replacing {
    fs::create_dir_all(store.join(PREVIOUS))?;
    fs::rename(&live, &previous)?;
  }
  if let Err(error) = fs::rename(prepared, &live) {
    if replacing {
      fs::rename(previous, live)?;
    }
    return Err(error.into());
  }
  if replacing && let Err(error) = recover(store) {
    log::warn!("[SkinSets] Published {id}, deferring backup cleanup: {error}");
  }
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn failed_publication_and_restart_keep_the_previous_set_together() {
    let dir = tempfile::tempdir().unwrap();
    let store = dir.path();
    let mut config = super::super::tests::config();
    config.id = "sample".into();
    let live = store.join(skin_set_mod_id(&config.id).unwrap());
    fs::create_dir(&live).unwrap();
    let original = serde_json::to_vec(&config).unwrap();
    fs::write(live.join(CONFIG_FILE), &original).unwrap();
    fs::write(live.join("package"), b"old").unwrap();
    let prepared = store.join("prepared");
    assert!(publish(store, &config.id, &prepared).is_err());
    assert_eq!(fs::read(live.join("package")).unwrap(), b"old");

    fs::rename(&live, store.join(PREVIOUS).join(&config.id)).unwrap();
    recover(store).unwrap();
    assert_eq!(fs::read(live.join(CONFIG_FILE)).unwrap(), original);
    assert_eq!(fs::read(live.join("package")).unwrap(), b"old");

    fs::create_dir(&prepared).unwrap();
    fs::write(prepared.join(CONFIG_FILE), b"new definition").unwrap();
    fs::write(prepared.join("package"), b"new").unwrap();
    publish(store, &config.id, &prepared).unwrap();
    recover(store).unwrap();
    assert_eq!(fs::read(live.join(CONFIG_FILE)).unwrap(), b"new definition");
    assert_eq!(fs::read(live.join("package")).unwrap(), b"new");
    assert!(!store.join(PREVIOUS).join(&config.id).exists());
  }
}
