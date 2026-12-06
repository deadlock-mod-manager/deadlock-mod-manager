//! Takes next-match skins out of the game folder before any match this client
//! did not start, and once the game exits, from a thread of its own: the
//! webview's timers slow down while the app is minimised or in the tray, and a
//! found match loads its map about a second after its lobby line.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use crate::live_match::{self, MatchmakingState};

/// Whether hot swap and its matchmaking pause are both on, mirrored from the
/// frontend. Overlays only exist once the frontend has run, so off until then.
static WATCHING: AtomicBool = AtomicBool::new(false);

/// Whether the guard holds the skins out right now. Applies check it under the
/// overlay lock, so none lands after the removal that starts a hold.
static HELD: AtomicBool = AtomicBool::new(false);

const TICK: Duration = Duration::from_millis(300);
const IDLE_TICK: Duration = Duration::from_secs(1);
const PROCESS_SCAN_EVERY: Duration = Duration::from_secs(2);

pub fn set_watching(watching: bool) {
  WATCHING.store(watching, Ordering::Relaxed);
}

pub fn holds() -> bool {
  HELD.load(Ordering::Relaxed)
}

/// Whether the skins must stay out. `None` is a game that runs but whose log
/// could not be read, which cannot tell a private match from matchmaking.
fn should_hold(watching: bool, running: bool, state: Option<MatchmakingState>) -> bool {
  watching && running && state != Some(MatchmakingState::Idle)
}

/// What a tick does about the overlays: remove them when a hold starts, and
/// again each tick until a removal left none in.
fn should_remove(hold: bool, cleared: bool) -> bool {
  hold && !cleared
}

pub fn spawn() {
  let started = std::thread::Builder::new()
    .name("matchmaking-guard".into())
    .spawn(move || {
      let mut last_scan: Option<Instant> = None;
      let mut cleared = false;
      let mut was_running = false;
      loop {
        let watching = WATCHING.load(Ordering::Relaxed);
        if watching && last_scan.is_none_or(|at| at.elapsed() >= PROCESS_SCAN_EVERY) {
          note_running_game();
          last_scan = Some(Instant::now());
        }
        let game_running = crate::game_session::running_since().is_some();
        if was_running && !game_running {
          super::overlay::remove_after_game_exit();
        }
        was_running = game_running;
        let running = watching && game_running;
        let game_path = running
          .then(|| live_match::cached_game_path(crate::game_presence::resolve_game_path))
          .flatten();
        let state = game_path
          .as_deref()
          .map(|path| live_match::status(path).matchmaking);
        let hold = should_hold(watching, running, state);
        HELD.store(hold, Ordering::Relaxed);
        if should_remove(hold, cleared) {
          cleared = game_path
            .as_deref()
            .is_some_and(super::overlay::remove_for_guard);
        } else if !hold {
          cleared = false;
        }
        std::thread::sleep(if watching { TICK } else { IDLE_TICK });
      }
    });
  if let Err(error) = started {
    log::warn!("Could not start the matchmaking guard: {error}");
  }
}

/// Feeds the running game's start to the log reader without waiting for the
/// frontend's poll. Skipped while a mod operation holds the manager; the
/// next scan catches up.
fn note_running_game() {
  // shortcut: the Flatpak sandbox hides the game from this scan, so there the
  // guard follows the frontend's host check; scan the host here if that lags.
  #[cfg(target_os = "linux")]
  if crate::flatpak::running_in_flatpak() {
    return;
  }
  let Ok(mut manager) = crate::commands::state::MANAGER.try_lock() else {
    return;
  };
  let Ok(processes) = manager.game_processes() else {
    return;
  };
  drop(manager);
  crate::game_session::note_processes(&processes);
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn holds_whenever_the_log_cannot_say_idle() {
    for guard in [
      Some(MatchmakingState::Active),
      Some(MatchmakingState::Member),
      Some(MatchmakingState::Unknown),
      None,
    ] {
      assert!(should_hold(true, true, guard), "{guard:?}");
    }
    assert!(!should_hold(true, true, Some(MatchmakingState::Idle)));
  }

  #[test]
  fn holds_nothing_when_off_or_the_game_is_closed() {
    assert!(!should_hold(false, true, Some(MatchmakingState::Active)));
    assert!(!should_hold(true, false, None));
  }

  #[test]
  fn removes_until_a_removal_leaves_nothing_in() {
    assert!(should_remove(true, false));
    assert!(!should_remove(true, true));
    assert!(!should_remove(false, false));
  }
}
