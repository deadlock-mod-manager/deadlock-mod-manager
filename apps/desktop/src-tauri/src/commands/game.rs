use std::future::Future;
use std::future::pending;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use crate::app_runtime::AppHandle;
use crate::errors::Error;
use crate::mod_manager::steam_manager::installed_build_id;
use crate::mod_manager::steam_uri_launcher::SteamUriLaunchMonitor;
use tauri::Emitter;
use tokio_util::sync::CancellationToken;

use super::game_process::{GAME_START_TIMEOUT, GameStartOutcome, wait_for_game_start};
use super::state::MANAGER;

const GAME_LAUNCH_POLL_INTERVAL: Duration = Duration::from_secs(2);

/// Cancels the `start_game` call in flight. A finished launch leaves its token
/// behind, and cancelling that is a no-op.
static LAUNCH_CANCEL: Mutex<Option<CancellationToken>> = Mutex::new(None);

/// Runs one `stop_game` at a time, from marking the session through undoing
/// the marks on failure, so an earlier Stop's rollback can't overwrite a later
/// Stop's marks.
static STOP_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// Protect staged mounts until launch succeeds, fails, or is cancelled.
pub(super) static GAMEINFO_LAUNCH: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

async fn await_launched_game(
  monitor: SteamUriLaunchMonitor,
  cancel: impl Future<Output = ()>,
) -> Result<(), Error> {
  if monitor.was_recorded() {
    return monitor.wait().await;
  }

  let launcher = monitor.wait();
  let game = wait_for_game_start(GAME_START_TIMEOUT, GAME_LAUNCH_POLL_INTERVAL, cancel);
  tokio::pin!(launcher, game);

  let outcome = tokio::select! {
    launcher_result = &mut launcher => {
      launcher_result?;
      game.await?
    }
    game_result = &mut game => game_result?,
  };

  match outcome {
    GameStartOutcome::Running => {
      log::info!("Confirmed Deadlock process started");
      crate::game_session::on_launch_confirmed();
      Ok(())
    }
    GameStartOutcome::TimedOut => Err(Error::GameLaunchFailed(format!(
      "Steam accepted the launch request, but Deadlock did not start within {} seconds",
      GAME_START_TIMEOUT.as_secs()
    ))),
    GameStartOutcome::Cancelled => {
      log::info!("Stopped waiting for Deadlock after the launch was cancelled");
      Err(Error::LaunchCancelled)
    }
  }
}

#[tauri::command]
pub async fn find_game_path() -> Result<String, Error> {
  let mut mod_manager = MANAGER.lock().unwrap();
  if crate::runtime_environment::is_e2e_active() {
    let configuration = crate::runtime_environment::current()
      .e2e()
      .expect("active E2E runtime has a configuration");
    let game_path = mod_manager.set_game_path(configuration.roots.game.clone())?;
    mod_manager.set_steam_path(configuration.roots.steam.clone())?;
    return Ok(game_path.to_string_lossy().into_owned());
  }
  if let Some(game_path) = crate::runtime_environment::dev_peer_game_path() {
    mod_manager.find_steam()?;
    let game_path = mod_manager.set_game_path(game_path)?;
    return Ok(game_path.to_string_lossy().into_owned());
  }
  match (mod_manager.find_steam(), mod_manager.find_game()) {
    (Ok(_), Ok(game_path)) => {
      log::info!("Found game at: {game_path:?}");
      crate::squads::overlay::sweep_leftovers_once();
      Ok(game_path.to_string_lossy().to_string())
    }
    (Err(e), _) => {
      log::error!("Failed to find Steam: {e}");
      Err(e)
    }
    (_, Err(e)) => {
      log::error!("Failed to find game: {e}");
      Err(e)
    }
  }
}

#[tauri::command]
pub async fn set_game_path(path: String) -> Result<String, Error> {
  let mut mod_manager = MANAGER.lock().unwrap();
  let path_buf = PathBuf::from(&path);
  crate::runtime_environment::ensure_e2e_managed_path(&path_buf)
    .map_err(Error::UnauthorizedPath)?;
  crate::runtime_environment::ensure_dev_peer_game_path(&path_buf)
    .map_err(Error::UnauthorizedPath)?;
  let game_path = mod_manager.set_game_path(path_buf)?;
  log::info!("Game path manually set to: {game_path:?}");
  crate::squads::overlay::sweep_leftovers_once();
  Ok(game_path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn find_steam_path() -> Result<String, Error> {
  let mut mod_manager = MANAGER.lock().unwrap();
  if crate::runtime_environment::is_e2e_active() {
    let configuration = crate::runtime_environment::current()
      .e2e()
      .expect("active E2E runtime has a configuration");
    let steam_path = mod_manager.set_steam_path(configuration.roots.steam.clone())?;
    return Ok(steam_path.to_string_lossy().into_owned());
  }
  let steam_path = mod_manager.find_steam_path()?;
  log::info!("Found Steam at: {steam_path:?}");
  Ok(steam_path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn set_steam_path(path: String) -> Result<String, Error> {
  let mut mod_manager = MANAGER.lock().unwrap();
  let path_buf = PathBuf::from(&path);
  crate::runtime_environment::ensure_e2e_managed_path(&path_buf)
    .map_err(Error::UnauthorizedPath)?;
  let steam_path = mod_manager.set_steam_path(path_buf)?;
  log::info!("Steam path manually set to: {steam_path:?}");
  Ok(steam_path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn clear_steam_path() -> Result<(), Error> {
  let mut mod_manager = MANAGER.lock().unwrap();
  if crate::runtime_environment::is_e2e_active() {
    let configuration = crate::runtime_environment::current()
      .e2e()
      .expect("active E2E runtime has a configuration");
    mod_manager.set_steam_path(configuration.roots.steam.clone())?;
    return Ok(());
  }
  mod_manager.clear_steam_path();
  Ok(())
}

#[tauri::command]
pub async fn start_game(
  app_handle: AppHandle,
  vanilla: bool,
  additional_args: String,
  profile_folder: Option<String>,
) -> Result<(), Error> {
  let _gameinfo_launch = GAMEINFO_LAUNCH.lock().await;
  log::info!(
    "Starting game with args: {:?} (vanilla: {:?}, profile: {:?})",
    additional_args,
    vanilla,
    profile_folder
  );
  crate::game_session::note_launch_requested(&additional_args);
  let cancel = CancellationToken::new();
  *LAUNCH_CANCEL.lock().unwrap() = Some(cancel.clone());

  crate::squads::overlay::remove_before_launch().await;
  let request = prepare_game_launch(vanilla, additional_args, profile_folder).await?;

  // Preparation can't be interrupted, but Steam must not be asked to start
  // the game once the player has cancelled.
  if cancel.is_cancelled() {
    return Err(Error::LaunchCancelled);
  }
  crate::match_sync::release_for_game_launch().await;
  if cancel.is_cancelled() {
    return Err(Error::LaunchCancelled);
  }
  app_handle.emit("launch-progress", "openingSteam").ok();
  let monitor = request.spawn()?;
  app_handle.emit("launch-progress", "waitingForGame").ok();
  await_launched_game(monitor, cancel.cancelled()).await
}

/// Stops the in-flight `start_game`. Once Steam has the launch request the game
/// may still start; this only stops waiting for it.
#[tauri::command]
pub fn cancel_launch() {
  if let Some(cancel) = LAUNCH_CANCEL.lock().unwrap().as_ref() {
    cancel.cancel();
  }
}

/// Launch preparation can build the compatibility repair package, which parses
/// every opted-in VPK, so it runs off the async worker threads.
async fn prepare_game_launch(
  vanilla: bool,
  additional_args: String,
  profile_folder: Option<String>,
) -> Result<crate::mod_manager::steam_uri_launcher::SteamUriLaunchRequest, Error> {
  tauri::async_runtime::spawn_blocking(move || {
    MANAGER
      .lock()
      .unwrap()
      .prepare_game_launch(vanilla, additional_args, profile_folder)
  })
  .await
  .map_err(|error| Error::BackgroundTaskFailed(format!("Could not prepare launch: {error}")))?
}

/// Launch the game without touching the search paths in `gameinfo.gi`.
///
/// The server-browser join flow writes its own (possibly layered) addon path
/// set via `apply_server_gameinfo` before launching; going through
/// `start_game` here would overwrite that with the active profile alone and
/// the server's required mods would never load. The performance config, which
/// never touches search paths, is still re-applied.
#[tauri::command]
pub async fn launch_game_direct(additional_args: String) -> Result<(), Error> {
  let _gameinfo_launch = GAMEINFO_LAUNCH.lock().await;
  log::info!("Launching game without search path changes, args: {additional_args:?}");
  crate::squads::overlay::remove_before_launch().await;
  crate::game_session::note_launch_requested(&additional_args);
  crate::match_sync::release_for_game_launch().await;

  let request = {
    let mod_manager = MANAGER.lock().unwrap();
    mod_manager.reapply_performance_config();
    mod_manager
      .get_steam_manager()
      .game_launch_request(&additional_args)?
  };

  await_launched_game(request.spawn()?, pending()).await
}

#[tauri::command]
pub async fn stop_game() -> Result<(), Error> {
  if crate::runtime_environment::records_game_launches() {
    return Ok(());
  }
  let _stop = STOP_LOCK.lock().await;
  // Before the kill, so the session's forced exit reads as ours.
  #[cfg_attr(not(target_os = "linux"), allow(unused_variables))]
  let stopped_session = crate::game_session::note_dmm_stop();
  #[cfg(target_os = "linux")]
  if crate::flatpak::running_in_flatpak() {
    if let Err(error) = crate::flatpak::game_process::stop_game().await {
      crate::game_session::note_dmm_stop_failed(stopped_session);
      return Err(error);
    }
    // Without a PID, the session can't see the game exit on its own.
    crate::game_session::note_dmm_stop_completed(stopped_session);
    return Ok(());
  }
  let mut mod_manager = MANAGER.lock().unwrap();
  mod_manager.stop_game()
}

#[tauri::command]
pub async fn is_game_running() -> Result<bool, Error> {
  // The sandbox hides the game. This is polled every few seconds, so a failed
  // host check is logged instead of raising an error toast on every poll, and
  // reports the last known state so it isn't taken for the game closing.
  #[cfg(target_os = "linux")]
  if crate::flatpak::running_in_flatpak() {
    let running = crate::flatpak::game_process::is_game_running()
      .await
      .unwrap_or_else(|error| {
        log::warn!("Could not check for the game on the host: {error}");
        crate::flatpak::game_process::last_known_running()
      });
    crate::game_session::note_running(running, None);
    return Ok(running);
  }
  // In E2E builds the scan sees only the world's stand-in game.
  let processes = MANAGER.lock().unwrap().game_processes()?;
  crate::game_session::observe(&processes);
  Ok(!processes.is_empty())
}

#[tauri::command]
pub async fn get_installed_build_id() -> Result<Option<u64>, Error> {
  let game_path = MANAGER
    .lock()
    .unwrap()
    .get_steam_manager()
    .get_game_path()
    .cloned();
  Ok(game_path.and_then(|path| installed_build_id(&path)))
}

/// Mirrors the "block actions while Deadlock is running" setting into the
/// backend, which is where the guard actually runs.
#[tauri::command]
pub async fn set_game_file_guard(enabled: bool) -> Result<(), Error> {
  crate::game_guard::set_enforced(enabled);
  Ok(())
}

/// Arms the one-shot override behind the warning dialog's "continue anyway".
/// Returns the token the confirmed retry passes back as `guardPermit`.
#[tauri::command]
pub async fn allow_next_game_file_operation(operation: String) -> Result<String, Error> {
  Ok(crate::game_guard::allow_next(operation))
}
