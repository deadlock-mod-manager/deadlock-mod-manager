//! Other code trusts a file by its name alone (a staged VPK that exists is
//! taken as complete), so a file is written next to its target first and only
//! then replaces it. An error or a crash never leaves a partial file there.

use crate::errors::Error;
#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;
use std::{fs, io, path::Path};

/// `dest`'s directory must exist.
pub fn copy(source: &Path, dest: &Path) -> Result<(), Error> {
  let directory = dest
    .parent()
    .ok_or_else(|| Error::InvalidInput(format!("{} has no parent", dest.display())))?;
  // Unix replaces a read-only target, Windows refuses to.
  #[cfg(windows)]
  crate::mod_manager::file_permissions::ensure_file_writable(dest)?;
  let file = fs::File::open(source)?;
  // A device would copy as an empty or endless file.
  if !file.metadata()?.is_file() {
    return Err(Error::InvalidInput(format!(
      "{} is not a regular file",
      source.display()
    )));
  }
  // Not `*.vpk`, and backups skip one a crash leaves behind.
  let mut builder = tempfile::Builder::new();
  builder.prefix(crate::mod_manager::shard::COPY_STAGING_PREFIX);
  // tempfile creates owner-only files; this gives the mode a new file gets.
  #[cfg(unix)]
  builder.permissions(fs::Permissions::from_mode(0o666));
  let mut temp = builder.tempfile_in(directory)?;
  // Not fs::copy, which carries a read-only source mode over, and a read-only
  // file in a profile blocks every later write to it. The large buffer spares
  // Windows io::copy's 8 KiB loop.
  let mut source = io::BufReader::with_capacity(1 << 20, file);
  io::copy(&mut source, &mut temp)?;
  // NTFS journals the rename but not the data, so a power loss before a sync
  // could leave the target full of NUL bytes.
  temp.as_file().sync_all()?;
  // A virus scanner often holds a file it just saw written. persist clears the
  // temporary attribute tempfile sets on Windows, and on failure it hands the
  // file back for the next attempt.
  let mut temp = Some(temp);
  crate::mod_manager::fs_retry::retry_file_operation(
    "replace",
    &dest.display().to_string(),
    || {
      let file = temp.take().expect("a failed persist returns the file");
      file.persist(dest).map(drop).map_err(|error| {
        temp = Some(error.file);
        error.error
      })
    },
  )?;
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;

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
    assert_eq!(
      fs::metadata(&dest).unwrap().permissions().mode() & 0o044,
      0o044
    );
  }
}
