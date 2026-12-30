#[cfg(target_os = "linux")]
pub(crate) mod idle_spin;
#[cfg(target_os = "linux")]
pub(crate) mod keyboard_focus;
#[cfg(target_os = "linux")]
mod nix_store;

pub type AppRuntime = tauri_runtime_cef::CefRuntime;

pub type AppHandle = tauri::AppHandle<AppRuntime>;

/// An empty CEF window can hide the KWallet or portal prompt blocking startup.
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

pub fn cef_runtime(identifier: &str) -> tauri_runtime_cef::Cef {
  use tauri_runtime_cef::SandboxPolicy;
  // Chromium cannot create a nested sandbox inside Flatpak.
  let sandbox = if crate::flatpak::running_in_flatpak() {
    SandboxPolicy::Disabled
  } else {
    SandboxPolicy::Auto
  };
  let runtime = tauri_runtime_cef::Cef::default()
    .sandbox(sandbox)
    // A hidden page's timers would slow down and, once its CPU budget is spent,
    // stop, and its process would drop to idle priority. Skins still swap
    // between matches while the app is minimized behind a busy game.
    .command_line_args([
      ("--disable-background-timer-throttling", None::<String>),
      ("--disable-renderer-backgrounding", None),
    ])
    .disable_features([
      "AimServerEligibilityEnabled",
      "AimServerRequestOnStartupEnabled",
      "AutofillServerCommunication",
      "OptimizationHints",
      // Drops a hidden page to idle priority despite the switch above.
      "PMProcessPriorityPolicy",
      // Keeps an empty renderer ready for a site this app never opens.
      "SpareRendererForSitePerProcess",
      "Translate",
      "TranslateRankerQuery",
      "TranslateRankerEnforcement",
    ]);
  #[cfg(target_os = "linux")]
  let runtime = if nix_store::sandbox_unavailable() {
    // The log plugin isn't up before the runtime starts.
    eprintln!(
      "[CEF] Running without the Chromium sandbox: this Nix build has no setuid chrome-sandbox \
       helper and this system blocks unprivileged user namespaces"
    );
    runtime.sandbox(SandboxPolicy::Disabled)
  } else {
    runtime
  };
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
  let (runtime, remote_debugging) = {
    let variable = if crate::runtime_environment::current().e2e().is_some() {
      "DMM_E2E_CDP_PORT"
    } else {
      "DMM_DEV_CDP_PORT"
    };
    match std::env::var(variable)
      .ok()
      .and_then(|value| value.parse::<u16>().ok())
    {
      Some(port @ 1024..) => (
        runtime.remote_debugging(tauri_runtime_cef::RemoteDebugging::Port {
          port,
          allowed_origins: Vec::new(),
        }),
        true,
      ),
      _ => (runtime, false),
    }
  };
  if let Some(configuration) = crate::runtime_environment::current().e2e() {
    let profile = configuration.roots.webview_data.join("cef");
    #[cfg(debug_assertions)]
    if remote_debugging {
      allow_remote_debugging(&profile);
    }
    // Chromium's own background services would otherwise contact Google during
    // fixture-only tests. Windows Chromium ignores the HTTP_PROXY environment.
    let proxy = configuration.endpoint(crate::runtime_environment::ServiceName::DmmApi);
    return runtime
      .root_cache_path(profile)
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
  // The lock check must use the same profile as CEF.
  let Some(profile) = dirs::cache_dir().map(|cache| cache.join(identifier).join("cef")) else {
    return runtime;
  };
  #[cfg(target_os = "linux")]
  if let Some(hostname) = sysinfo::System::host_name() {
    remove_stale_profile_lock(&profile, &hostname);
  }
  #[cfg(debug_assertions)]
  if remote_debugging {
    allow_remote_debugging(&profile);
  }
  runtime.root_cache_path(profile)
}

/// Lets Chromium delete the closed browsers before tauri-runtime-cef shuts CEF down.
///
/// Chromium only schedules that deletion when a browser closes. One still pending
/// at `cef::shutdown` is deleted after the state its destructor reads, which
/// crashes the process. CEF can't report being idle, so this pumps for as long as
/// its own sample application does after leaving the message loop.
pub fn finish_closing_browsers() {
  for _ in 0..10 {
    cef::do_message_loop_work();
    std::thread::sleep(std::time::Duration::from_millis(50));
  }
}

/// tauri-runtime-cef 3.0.0-alpha.8 writes `devtools.remote_debugging.allowed =
/// false` into the profile's `Local State` on every run without a CDP transport
/// and never writes it back when one is configured. Chromium reads it while
/// starting the DevTools server, before `Cef::global_preference` would apply, so
/// the stale value has to be cleared on disk before CEF starts.
#[cfg(debug_assertions)]
fn allow_remote_debugging(profile: &std::path::Path) {
  let path = profile.join("Local State");
  let Ok(contents) = std::fs::read(&path) else {
    return;
  };
  let Ok(mut state) = serde_json::from_slice::<serde_json::Value>(&contents) else {
    return;
  };
  match state.pointer_mut("/devtools/remote_debugging/allowed") {
    Some(allowed) if allowed.as_bool() == Some(false) => *allowed = true.into(),
    _ => return,
  }
  // The log plugin isn't up before the runtime starts.
  match std::fs::write(&path, state.to_string()) {
    Ok(()) => eprintln!("[CEF] Re-allowed remote debugging in {}", path.display()),
    Err(error) => eprintln!("[CEF] Could not update {}: {error}", path.display()),
  }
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

#[cfg(all(test, debug_assertions))]
mod remote_debugging_tests {
  use super::allow_remote_debugging;

  #[test]
  fn re_allows_remote_debugging_a_previous_run_disallowed() {
    let profile = tempfile::tempdir().unwrap();
    let local_state = profile.path().join("Local State");
    std::fs::write(
      &local_state,
      r#"{"browser":{"enabled_labs_experiments":[]},"devtools":{"remote_debugging":{"allowed":false}}}"#,
    )
    .unwrap();

    allow_remote_debugging(profile.path());

    let state: serde_json::Value =
      serde_json::from_slice(&std::fs::read(&local_state).unwrap()).unwrap();
    assert_eq!(
      state.pointer("/devtools/remote_debugging/allowed"),
      Some(&serde_json::Value::Bool(true))
    );
    assert!(state.pointer("/browser/enabled_labs_experiments").is_some());
  }
}
