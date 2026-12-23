//! The one place that checks whether the game runs. It has its own thread, so
//! it keeps going while the page is paused in the tray, and its own process
//! list, so a scan never waits for the mod manager or holds it up.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex, PoisonError};
use std::time::Duration;

use tauri::Emitter;

use crate::app_runtime::AppHandle;
use crate::errors::Error;
use crate::mod_manager::game_process_manager::GameProcessManager;

const SCAN_EVERY: Duration = Duration::from_secs(5);
const CHECKED_EVENT: &str = "game-running-checked";

static PROCESSES: LazyLock<Mutex<GameProcessManager>> =
  LazyLock::new(|| Mutex::new(GameProcessManager::new()));
static RUNNING: AtomicBool = AtomicBool::new(false);

/// What the newest check found.
pub fn is_running() -> bool {
  RUNNING.load(Ordering::Relaxed)
}

/// Checks now and records the answer for crash checks and the log readers.
pub async fn check() -> Result<bool, Error> {
  // The sandbox hides the game. A failed host check reports the last known
  // state, so it isn't taken for the game closing.
  #[cfg(target_os = "linux")]
  if crate::flatpak::running_in_flatpak() {
    let running = crate::flatpak::game_process::is_game_running()
      .await
      .unwrap_or_else(|error| {
        log::warn!("Could not check for the game on the host: {error}");
        crate::flatpak::game_process::last_known_running()
      });
    crate::game_session::note_running(running, None);
    RUNNING.store(running, Ordering::Relaxed);
    return Ok(running);
  }
  scan()
}

/// The check for callers without an async runtime. The Flatpak sandbox hides
/// the game from it.
pub fn scan() -> Result<bool, Error> {
  // In E2E builds the scan sees only the world's stand-in game.
  let mut manager = PROCESSES.lock().unwrap_or_else(PoisonError::into_inner);
  let processes = manager.game_processes()?;
  crate::game_session::observe(&processes);
  let running = !processes.is_empty();
  // Stored under the lock, so an older scan can't overwrite a newer answer.
  RUNNING.store(running, Ordering::Relaxed);
  Ok(running)
}

/// Scans for the rest of the run and tells the page every answer. The page
/// also asks on its own, around a launch or a stop, so reporting only what
/// changed between two scans here could leave it with a stale answer.
pub fn spawn(app: AppHandle) {
  tauri::async_runtime::spawn(async move {
    loop {
      match check().await {
        Ok(running) => {
          if let Err(error) = app.emit(CHECKED_EVENT, running) {
            log::warn!("Could not report the game's state: {error}");
          }
        }
        Err(error) => log::warn!("Could not check whether the game runs: {error}"),
      }
      tokio::time::sleep(SCAN_EVERY).await;
    }
  });
}
