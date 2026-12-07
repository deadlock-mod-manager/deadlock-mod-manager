//! Whether the game runs and since when, from the process scans the app does
//! anyway. Everything that asks "is this the running game's log" reads it here.

use std::path::Path;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::mod_manager::game_process_manager::GameProcess;

static RUNNING_SINCE: Mutex<Option<SystemTime>> = Mutex::new(None);

/// Records whether the game runs. `started` is the process start when the OS
/// tells it; otherwise the first scan that saw the game stands in.
pub fn note_running(running: bool, started: Option<SystemTime>) {
  let mut since = RUNNING_SINCE.lock().unwrap_or_else(PoisonError::into_inner);
  *since = running.then(|| started.or(*since).unwrap_or_else(SystemTime::now));
}

/// Records a process scan: running while it found any, since the earliest start.
pub fn note_processes(processes: &[GameProcess]) {
  let started = processes
    .iter()
    .map(|process| process.start_time)
    .filter(|start| *start > 0)
    .min()
    .map(|start| UNIX_EPOCH + Duration::from_secs(start));
  note_running(!processes.is_empty(), started);
}

pub fn running_since() -> Option<SystemTime> {
  *RUNNING_SINCE.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Whether the running game wrote the console log at `path`. Without
/// `-condebug` the game leaves the log of an earlier run in place.
pub fn current_run_log(path: &Path) -> bool {
  let modified = std::fs::metadata(path)
    .and_then(|metadata| metadata.modified())
    .ok();
  written_since(running_since(), modified)
}

fn written_since(game_started: Option<SystemTime>, modified: Option<SystemTime>) -> bool {
  matches!((game_started, modified), (Some(started), Some(modified)) if modified >= started)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn only_a_log_written_since_the_game_started_can_tell() {
    let started = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000);
    let before = started - Duration::from_secs(1);
    let after = started + Duration::from_secs(1);

    assert!(written_since(Some(started), Some(after)));
    // Left from an earlier run: the game does not write it this time.
    assert!(!written_since(Some(started), Some(before)));
    assert!(!written_since(None, Some(after)));
    assert!(!written_since(Some(started), None));
  }
}
