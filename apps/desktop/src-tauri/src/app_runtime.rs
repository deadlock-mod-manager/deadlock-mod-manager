// CEF builds patch `tauri` to the upstream `feat/cef` branch, where the
// runtime lives in its own crate instead of behind a `tauri` feature
// (see `scripts/cef-patch.ts`).
#[cfg(feature = "cef")]
pub type AppRuntime = tauri_runtime_cef::CefRuntime;

#[cfg(not(feature = "cef"))]
pub type AppRuntime = tauri::Wry;

pub type AppHandle = tauri::AppHandle<AppRuntime>;

/// Chromium can't create its sandbox inside Flatpak's, and the runtime only
/// detects that case for AppImages. It also ignores Chromium switches passed on
/// the real command line, so `--no-sandbox` has to be set here. On Linux this
/// also clears a profile lock that would stop CEF from starting.
#[cfg(feature = "cef")]
pub fn cef_runtime(identifier: &str) -> tauri_runtime_cef::Cef {
  use tauri_runtime_cef::SandboxPolicy;
  let sandbox = if crate::flatpak::running_in_flatpak() {
    SandboxPolicy::Disabled
  } else {
    SandboxPolicy::Auto
  };
  let runtime = tauri_runtime_cef::Cef::default().sandbox(sandbox);
  // The runtime's own default, set explicitly so the lock check below uses
  // the same profile.
  let Some(profile) = dirs::cache_dir().map(|cache| cache.join(identifier).join("cef")) else {
    return runtime;
  };
  #[cfg(target_os = "linux")]
  if let Some(hostname) = sysinfo::System::host_name() {
    remove_stale_profile_lock(&profile, &hostname);
  }
  runtime.root_cache_path(profile)
}

/// Chromium refuses a profile whose `SingletonLock` names another host, and
/// CEF then fails to start. The lock outlives any exit that skips CEF's
/// shutdown, such as SIGTERM on logout. Like Chromium, treat a lock as live
/// only while its `SingletonSocket` accepts connections. That can't see an
/// instance on another machine sharing this cache directory, the case
/// Chromium's host check is for, so it would be unlocked too.
#[cfg(all(target_os = "linux", any(test, feature = "cef")))]
fn remove_stale_profile_lock(profile: &std::path::Path, hostname: &str) {
  let lock = profile.join("SingletonLock");
  let Ok(target) = std::fs::read_link(&lock) else {
    return;
  };
  // Chromium writes the lock as `<hostname>-<pid>` and recovers its own host's.
  let Some((lock_host, _pid)) = target.to_str().and_then(|target| target.rsplit_once('-')) else {
    return;
  };
  if lock_host == hostname {
    return;
  }
  if socket_may_be_live(profile.join("SingletonSocket")) {
    return;
  }
  // Another start may have replaced the lock while the probe waited.
  if !std::fs::read_link(&lock).is_ok_and(|current| current == target) {
    return;
  }
  // The log plugin isn't up before the runtime starts.
  match std::fs::remove_file(&lock) {
    Ok(()) => eprintln!("[CEF] Removed a stale profile lock from host {lock_host}"),
    // A start running at the same moment removed it first.
    Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
    Err(error) => eprintln!("[CEF] Could not remove the stale profile lock: {error}"),
  }
}

/// A hung instance with a full backlog would block `connect` for good, and
/// this runs before the window exists, so an answer that doesn't come in time
/// counts as live.
#[cfg(all(target_os = "linux", any(test, feature = "cef")))]
fn socket_may_be_live(socket: std::path::PathBuf) -> bool {
  let (sender, receiver) = std::sync::mpsc::channel();
  let probe = std::thread::Builder::new().spawn(move || {
    let _ = sender.send(std::os::unix::net::UnixStream::connect(socket).is_ok());
  });
  if probe.is_err() {
    return true;
  }
  receiver
    .recv_timeout(std::time::Duration::from_millis(200))
    .unwrap_or(true)
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
  use super::remove_stale_profile_lock;
  use std::os::unix::{fs::symlink, net::UnixListener};

  fn profile_locked_by(host_and_pid: &str) -> tempfile::TempDir {
    let profile = tempfile::tempdir().unwrap();
    symlink(host_and_pid, profile.path().join("SingletonLock")).unwrap();
    profile
  }

  fn locked(profile: &tempfile::TempDir) -> bool {
    profile
      .path()
      .join("SingletonLock")
      .symlink_metadata()
      .is_ok()
  }

  #[test]
  fn removes_a_dead_lock_from_another_host() {
    let profile = profile_locked_by("old-host-18");
    remove_stale_profile_lock(profile.path(), "new-host");
    assert!(!locked(&profile));
  }

  #[test]
  fn keeps_a_lock_whose_instance_still_listens() {
    let profile = profile_locked_by("old-host-18");
    let _instance = UnixListener::bind(profile.path().join("SingletonSocket")).unwrap();
    remove_stale_profile_lock(profile.path(), "new-host");
    assert!(locked(&profile));
  }

  #[test]
  fn leaves_a_lock_from_this_host_to_chromium() {
    let profile = profile_locked_by("new-host-18");
    remove_stale_profile_lock(profile.path(), "new-host");
    assert!(locked(&profile));
  }
}
