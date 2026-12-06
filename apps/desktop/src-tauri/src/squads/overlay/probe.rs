//! Whether a process holds a file open, asked of Windows Restart Manager. It
//! only reads the system's handle table, so unlike an exclusive open it never
//! makes the game's own open fail.

use std::path::Path;

/// Restart Manager's answer for one file: the number of processes holding it,
/// or the Win32 error of the first call that failed.
type Holders = Result<u32, u32>;

/// Anything but a clean "no process" counts as held: a probe failure must never
/// lead to a write.
fn held_from(holders: Holders) -> bool {
  !matches!(holders, Ok(0))
}

/// A missing file is free. So is a folder: no write or rename can replace it,
/// and the caller's own operation reports it.
pub(super) fn in_use(path: &Path) -> bool {
  match std::fs::symlink_metadata(path) {
    Ok(metadata) if metadata.is_dir() => return false,
    Err(error) if error.kind() == std::io::ErrorKind::NotFound => return false,
    _ => {}
  }
  let holders = holders(path);
  if let Err(code) = holders {
    log::warn!("Restart Manager could not tell whether a Squads overlay file is in use ({code})");
  }
  held_from(holders)
}

#[cfg(windows)]
fn holders(path: &Path) -> Holders {
  use std::os::windows::ffi::OsStrExt;

  use windows::Win32::Foundation::{ERROR_MORE_DATA, ERROR_SUCCESS, WIN32_ERROR};
  use windows::Win32::System::RestartManager::{
    CCH_RM_SESSION_KEY, RmEndSession, RmGetList, RmRegisterResources, RmStartSession,
  };
  use windows::core::{PCWSTR, PWSTR};

  /// Sessions are a limited per-user resource: ended on every path.
  struct Session(u32);
  impl Drop for Session {
    fn drop(&mut self) {
      // SAFETY: the handle came from a successful RmStartSession.
      unsafe {
        let _ = RmEndSession(self.0);
      }
    }
  }
  let check = |error: WIN32_ERROR| {
    if error == ERROR_SUCCESS {
      Ok(())
    } else {
      Err(error.0)
    }
  };

  let mut key = [0u16; CCH_RM_SESSION_KEY as usize + 1];
  let mut handle = 0u32;
  // SAFETY: `key` holds CCH_RM_SESSION_KEY + 1 characters, as required.
  check(unsafe { RmStartSession(&mut handle, 0, PWSTR(key.as_mut_ptr())) })?;
  let session = Session(handle);

  let wide: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
  // SAFETY: `wide` is NUL-terminated and outlives the call.
  check(unsafe { RmRegisterResources(session.0, Some(&[PCWSTR(wide.as_ptr())]), None, None) })?;

  let (mut needed, mut count, mut reasons) = (0u32, 0u32, 0u32);
  // SAFETY: an empty array of length 0; Restart Manager only writes the counts.
  let listed = unsafe { RmGetList(session.0, &mut needed, &mut count, None, &mut reasons) };
  match listed {
    ERROR_SUCCESS => Ok(needed),
    // The process list did not fit the empty array: someone holds it.
    ERROR_MORE_DATA => Ok(needed.max(1)),
    error => Err(error.0),
  }
}

/// shortcut: only Windows is probed; elsewhere replacing an open file is safe
/// for the reader, but the game may keep reading the old inode.
#[cfg(not(windows))]
fn holders(_path: &Path) -> Holders {
  Ok(0)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn a_restart_manager_error_counts_as_held() {
    assert!(held_from(Err(5)));
    assert!(held_from(Ok(1)));
    assert!(!held_from(Ok(0)));
  }

  #[test]
  fn a_missing_file_is_free() {
    let temp = tempfile::tempdir().unwrap();
    assert!(!in_use(&temp.path().join("absent.vpk")));
  }

  #[cfg(windows)]
  #[test]
  fn a_file_this_process_holds_is_held_and_a_closed_one_is_free() {
    use std::os::windows::fs::OpenOptionsExt;
    const FILE_SHARE_READ: u32 = 1;

    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("start.vpk");
    std::fs::write(&path, b"map").unwrap();
    assert!(!in_use(&path));
    let held = std::fs::OpenOptions::new()
      .read(true)
      .share_mode(FILE_SHARE_READ)
      .open(&path)
      .unwrap();
    assert!(in_use(&path));
    drop(held);
    assert!(!in_use(&path));
  }
}
