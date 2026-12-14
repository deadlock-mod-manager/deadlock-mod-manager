pub type AppRuntime = tauri_runtime_cef::CefRuntime;

pub type AppHandle = tauri::AppHandle<AppRuntime>;

/// Chromium can wait for KWallet or a desktop portal before loading the app.
/// Mapping an empty main window then can hide the prompt behind it.
#[cfg(target_os = "linux")]
pub fn defer_main_window(
  builder: tauri::Builder<AppRuntime>,
  context: &mut tauri::Context<AppRuntime>,
) -> tauri::Builder<AppRuntime> {
  use std::{sync::Arc, time::Duration};
  use tauri::webview::PageLoadEvent;
  use tokio::sync::Notify;

  let Some(main) = context
    .config_mut()
    .app
    .windows
    .iter_mut()
    .find(|window| window.label == "main" && window.visible)
  else {
    return builder;
  };
  main.visible = false;

  let loaded = Arc::new(Notify::new());
  let ready = loaded.clone();
  builder.plugin(
    tauri::plugin::Builder::<AppRuntime>::new("linux-startup")
      .on_page_load(move |webview, page| {
        // CEF first loads an internal data: URL before the app document.
        if webview.label() == "main"
          && matches!(page.url().scheme(), "http" | "https")
          && matches!(page.event(), PageLoadEvent::Finished)
        {
          loaded.notify_one();
        }
      })
      .on_window_ready(move |window| {
        if window.label() != "main" {
          return;
        }
        let ready = ready.clone();
        tauri::async_runtime::spawn(async move {
          // A failed navigation must still leave a window the user can close.
          let _ = tokio::time::timeout(Duration::from_secs(60), ready.notified()).await;
          if let Err(error) = window.show() {
            log::error!("[CEF] Could not show the main window: {error}");
          }
        });
      })
      .build(),
  )
}

/// Chromium can't create its sandbox inside Flatpak's, and the runtime only
/// detects that case for AppImages. It also ignores Chromium switches passed on
/// the real command line, so `--no-sandbox` has to be set here. On Linux this
/// also clears a profile lock that would stop CEF from starting.
pub fn cef_runtime(identifier: &str) -> tauri_runtime_cef::Cef {
  use tauri_runtime_cef::SandboxPolicy;
  let sandbox = if crate::flatpak::running_in_flatpak() {
    SandboxPolicy::Disabled
  } else {
    SandboxPolicy::Auto
  };
  // Browser suggestions, translation and autofill have no role in the app.
  // Leave Chromium's security services and component updates enabled.
  let runtime = tauri_runtime_cef::Cef::default()
    .sandbox(sandbox)
    .disable_features([
      "AimServerEligibilityEnabled",
      "AimServerRequestOnStartupEnabled",
      "AutofillServerCommunication",
      "OptimizationHints",
      "Translate",
      "TranslateRankerQuery",
      "TranslateRankerEnforcement",
    ]);
  // Isolated CI containers may lack both user namespaces and a setuid helper.
  #[cfg(all(target_os = "linux", feature = "e2e-harness", debug_assertions))]
  let runtime = if crate::runtime_environment::current().e2e().is_some()
    && std::env::var("DMM_E2E_NO_SANDBOX").as_deref() == Ok("1")
  {
    runtime.sandbox(SandboxPolicy::Disabled)
  } else {
    runtime
  };
  #[cfg(debug_assertions)]
  let runtime = {
    let variable = if crate::runtime_environment::current().e2e().is_some() {
      "DMM_E2E_CDP_PORT"
    } else {
      "DMM_DEV_CDP_PORT"
    };
    match std::env::var(variable)
      .ok()
      .and_then(|value| value.parse::<u16>().ok())
    {
      Some(port @ 1024..) => runtime.remote_debugging(tauri_runtime_cef::RemoteDebugging::Port {
        port,
        allowed_origins: Vec::new(),
      }),
      _ => runtime,
    }
  };
  if let Some(configuration) = crate::runtime_environment::current().e2e() {
    // Chromium's own background services would otherwise contact Google during
    // fixture-only tests. Windows Chromium ignores the HTTP_PROXY environment.
    let proxy = configuration.endpoint(crate::runtime_environment::ServiceName::DmmApi);
    return runtime
      .root_cache_path(configuration.roots.webview_data.join("cef"))
      .command_line_arg("--proxy-server", Some(proxy))
      .component_updates(false)
      // Chromium still checks components on demand when periodic updates are off.
      .command_line_arg(
        "--component-updater",
        Some(format!("url-source={proxy}/chromium/components")),
      )
      .command_line_args([
        ("--disable-background-networking", None::<String>),
        ("--disable-extensions", None),
        ("--disable-sync", None),
      ])
      .disable_features(["NetworkTimeServiceQuerying"]);
  }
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
#[cfg(target_os = "linux")]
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
    Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
    Err(error) => eprintln!("[CEF] Could not remove the stale profile lock: {error}"),
  }
}

/// A hung instance with a full backlog would block `connect` for good, and
/// this runs before the window exists, so an answer that doesn't come in time
/// counts as live.
#[cfg(target_os = "linux")]
fn socket_may_be_live(socket: std::path::PathBuf) -> bool {
  let (sender, receiver) = std::sync::mpsc::channel();
  // If the spawn fails, the dropped sender ends the wait below as live.
  let _ = std::thread::Builder::new().spawn(move || {
    let _ = sender.send(std::os::unix::net::UnixStream::connect(socket).is_ok());
  });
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
}
