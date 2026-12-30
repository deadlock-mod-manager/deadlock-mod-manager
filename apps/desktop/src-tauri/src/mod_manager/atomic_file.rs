//! Other code trusts a file by its name alone (a staged VPK that exists is
//! taken as complete), so a file is written next to its target first and only
//! then replaces it. An error or a crash never leaves a partial file there.

use crate::errors::Error;
use std::{
  fs,
  io::{self, Write},
  path::Path,
};

/// Atomically replace `dest` with a synced staged file, retrying transient
/// antivirus/sharing locks.
pub fn replace_staged(staged: tempfile::TempPath, dest: &Path) -> Result<(), Error> {
  crate::mod_manager::fs_retry::retry_file_operation(
    "replace",
    &dest.display().to_string(),
    || fs::rename(&staged, dest),
  )?;
  Ok(())
}

/// Write `bytes` to a sibling temp file, fsync it, and atomically replace `dest`.
pub fn write_bytes(dest: &Path, bytes: &[u8]) -> Result<(), Error> {
  let directory = dest
    .parent()
    .ok_or_else(|| Error::InvalidInput(format!("{} has no parent", dest.display())))?;
  fs::create_dir_all(directory)?;
  let mut staged = tempfile::NamedTempFile::new_in(directory)?;
  staged.write_all(bytes)?;
  staged.as_file_mut().flush()?;
  staged.as_file().sync_all()?;
  replace_staged(staged.into_temp_path(), dest)
}

/// `dest`'s directory must exist.
pub fn copy(source: &Path, dest: &Path) -> Result<(), Error> {
  let file = fs::File::open(source)?;
  // A device would copy as an empty or endless file.
  if !file.metadata()?.is_file() {
    return Err(Error::InvalidInput(format!(
      "{} is not a regular file",
      source.display()
    )));
  }
  // Not fs::copy, which carries a read-only source mode over, and a read-only
  // file in a profile blocks every later write to it. The large buffer spares
  // Windows io::copy's 8 KiB loop.
  let mut source = io::BufReader::with_capacity(1 << 20, file);
  create(dest, |output| {
    io::copy(&mut source, output)?;
    Ok(())
  })
}

/// Replaces `dest` with what `write` puts in the file it gets. `dest`'s
/// directory must exist.
pub fn create(
  dest: &Path,
  write: impl FnOnce(&mut fs::File) -> Result<(), Error>,
) -> Result<(), Error> {
  let directory = dest
    .parent()
    .ok_or_else(|| Error::InvalidInput(format!("{} has no parent", dest.display())))?;
  // Unix replaces a read-only target, Windows refuses to.
  #[cfg(windows)]
  crate::mod_manager::file_permissions::ensure_file_writable(dest)?;
  // Not `*.vpk`, and backups skip one a crash leaves behind. Opened by std, as
  // tempfile's own open marks the file temporary on Windows and owner-only on
  // Unix.
  let mut temp = tempfile::Builder::new()
    .prefix(crate::mod_manager::shard::COPY_STAGING_PREFIX)
    .make_in(directory, |path| {
      fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
    })?;
  write(temp.as_file_mut())?;
  // NTFS journals the rename but not the data, so a power loss before a sync
  // could leave the target full of NUL bytes.
  temp.as_file().sync_all()?;
  // A virus scanner often holds a file it just saw written. std's rename, not
  // tempfile's persist, which hands Windows a path it rejects past MAX_PATH.
  replace_staged(temp.into_temp_path(), dest)
}

#[cfg(test)]
mod tests {
  use super::*;
  #[cfg(unix)]
  use std::os::unix::fs::PermissionsExt;

  /// Reading /proc/self/mem from offset 0 fails, so the copy breaks off after
  /// creating its output, as it would on a full disk or a killed process.
  #[cfg(target_os = "linux")]
  #[test]
  fn a_failed_copy_leaves_nothing_at_the_destination() {
    let temp = tempfile::tempdir().unwrap();

    let copy = super::copy(Path::new("/proc/self/mem"), &temp.path().join("1.vpk"));

    assert!(copy.is_err());
    assert_eq!(fs::read_dir(temp.path()).unwrap().count(), 0);
  }

  /// Moving the mods store deletes the source after copying it.
  #[cfg(unix)]
  #[test]
  fn refuses_a_source_that_is_not_a_regular_file() {
    let temp = tempfile::tempdir().unwrap();

    let copy = super::copy(Path::new("/dev/null"), &temp.path().join("1.vpk"));

    assert!(matches!(copy, Err(Error::InvalidInput(_))));
    assert_eq!(fs::read_dir(temp.path()).unwrap().count(), 0);
  }

  /// Archives can carry read-only VPKs.
  #[test]
  fn copies_a_read_only_source_to_a_writable_file() {
    let temp = tempfile::tempdir().unwrap();
    let source = temp.path().join("source.vpk");
    fs::write(&source, b"vpk").unwrap();
    let mut permissions = fs::metadata(&source).unwrap().permissions();
    permissions.set_readonly(true);
    fs::set_permissions(&source, permissions).unwrap();
    let dest = temp.path().join("1_pak01_dir.vpk");

    super::copy(&source, &dest).unwrap();

    assert_eq!(fs::read(&dest).unwrap(), b"vpk");
    assert!(!fs::metadata(&dest).unwrap().permissions().readonly());
    #[cfg(unix)]
    {
      let created = temp.path().join("created.vpk");
      fs::write(&created, b"").unwrap();
      let mode = |path: &Path| fs::metadata(path).unwrap().permissions().mode() & 0o777;
      assert_eq!(mode(&dest), mode(&created));
    }
  }

  /// Game folders in deep Steam libraries pass Windows' 260-character limit.
  #[test]
  fn copies_into_a_folder_past_max_path() {
    let temp = tempfile::tempdir().unwrap();
    let source = temp.path().join("source.vpk");
    fs::write(&source, b"vpk").unwrap();
    let folder = temp.path().join("a".repeat(120)).join("b".repeat(120));
    fs::create_dir_all(&folder).unwrap();
    let dest = folder.join("pak01_dir.vpk");

    super::copy(&source, &dest).unwrap();

    assert_eq!(fs::read(&dest).unwrap(), b"vpk");
  }
}
