//! Other code trusts a file by its name alone (a staged VPK that exists is
//! taken as complete), so a file is written next to its target first and only
//! then replaces it. An error or a crash never leaves a partial file there.

use crate::errors::Error;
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
  // As fs::copy does: a device would copy as an empty or endless file.
  if !file.metadata()?.is_file() {
    return Err(Error::InvalidInput(format!(
      "{} is not a regular file",
      source.display()
    )));
  }
  // Never `*.vpk`, removed on drop if the copy fails, and skipped by backups
  // if a crash leaves it behind.
  let mut temp = tempfile::Builder::new()
    .prefix(crate::mod_manager::shard::COPY_STAGING_PREFIX)
    .tempfile_in(directory)?;
  // Not fs::copy, which carries a read-only source mode over, and a read-only
  // file in a profile blocks every later write to it.
  // The 1 MiB reader buffer spares Windows an 8 KiB read/write loop.
  let mut source = io::BufReader::with_capacity(1 << 20, file);
  io::copy(&mut source, temp.as_file_mut())?;
  // NTFS journals the rename but not the data, so a power loss before a sync
  // could leave the target full of NUL bytes.
  temp.as_file().sync_all()?;
  // A virus scanner often holds a file it just saw written. Unlike fs::rename,
  // persist clears the temporary attribute tempfile sets on Windows, and on
  // failure it hands the file back for the next attempt.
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
