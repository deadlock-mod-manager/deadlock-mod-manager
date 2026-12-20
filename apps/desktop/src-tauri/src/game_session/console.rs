//! The clean-shutdown lines Deadlock prints to `game/citadel/console.log` when
//! it quits normally. The log only exists with `-condebug`, and the next
//! launch truncates it.

use std::path::Path;

use chrono::{DateTime, Utc};

pub use deadlock_discord_presence::console_log_path;

const TAIL_BYTES: u64 = 8 * 1024;
const COPY_PREFIX: &str = "console-";
const KEPT_COPIES: usize = 10;

/// engine2.dll prints these as the last lines of a normal quit
/// (`ShutdownSource2Logging` is the very last).
const SHUTDOWN_MARKERS: [&str; 2] = ["ShutdownSource2Logging", "Source2Shutdown"];

fn has_shutdown_marker(tail: &str) -> bool {
  SHUTDOWN_MARKERS.iter().any(|marker| tail.contains(marker))
}

/// `None` when the log is missing; `Some(false)` when it ends without the
/// shutdown lines.
pub fn ended_cleanly(path: &Path) -> Option<bool> {
  super::read_tail(path, TAIL_BYTES).map(|tail| has_shutdown_marker(&tail))
}

/// Whether a run that started at `started_at` wrote the shutdown lines. The
/// game truncates the log a few seconds after its process appears, so until
/// then the log still ends with the previous run's clean shutdown.
pub fn run_ended_cleanly(path: &Path, started_at: DateTime<Utc>) -> bool {
  let written_by_run = std::fs::metadata(path)
    .and_then(|metadata| metadata.modified())
    .is_ok_and(|modified| DateTime::<Utc>::from(modified) >= started_at);
  written_by_run && ended_cleanly(path) == Some(true)
}

/// Copies a finished run's log into `dir` as `console-<stamp>-<outcome>.log`,
/// since the next launch truncates it, and keeps only the newest copies.
/// `stamp` must sort by time.
pub fn keep_copy(log: &Path, dir: &Path, stamp: &str, outcome: &str) -> std::io::Result<()> {
  std::fs::create_dir_all(dir)?;
  std::fs::copy(log, dir.join(format!("{COPY_PREFIX}{stamp}-{outcome}.log")))?;
  let mut copies: Vec<_> = std::fs::read_dir(dir)?
    .flatten()
    .map(|entry| entry.path())
    .filter(|path| {
      path
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.starts_with(COPY_PREFIX) && name.ends_with(".log"))
    })
    .collect();
  copies.sort();
  for old in copies.iter().rev().skip(KEPT_COPIES) {
    std::fs::remove_file(old)?;
  }
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn keeps_the_newest_copies_and_nothing_else() {
    let game = tempfile::tempdir().unwrap();
    let log = game.path().join("console.log");
    std::fs::write(&log, "FPS: Avg=142.2\n").unwrap();
    let dir = game.path().join("copies");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("notes.txt"), "mine").unwrap();

    for day in 1..=KEPT_COPIES + 2 {
      keep_copy(&log, &dir, &format!("202612{day:02}-120000"), "clean").unwrap();
    }

    let mut names: Vec<_> = std::fs::read_dir(&dir)
      .unwrap()
      .map(|entry| entry.unwrap().file_name().into_string().unwrap())
      .collect();
    names.sort();
    assert_eq!(names.len(), KEPT_COPIES + 1);
    assert_eq!(names[0], "console-20261203-120000-clean.log");
    assert!(names.contains(&"notes.txt".to_string()));
    assert_eq!(
      std::fs::read_to_string(dir.join("console-20261212-120000-clean.log")).unwrap(),
      "FPS: Avg=142.2\n"
    );
  }

  const CLEAN_TAIL: &str = "[HostStateManager] Host activate: Quitting\r\nDispatching EventAppShutdown_t {\r\nMainLoop returning\r\nSource2Shutdown\r\nShutdownSource2Logging\r\n";

  #[test]
  fn detects_the_shutdown_lines() {
    assert!(has_shutdown_marker(CLEAN_TAIL));
    assert!(has_shutdown_marker("...\nSource2Shutdown\n"));
  }

  #[test]
  fn a_log_that_stops_mid_game_is_not_clean() {
    assert!(!has_shutdown_marker(
      "[Client] CL:  Connected to '127.0.0.1:27015'\n[Server] SV:  Spawn Server: dl_midtown\n"
    ));
  }

  #[test]
  fn reads_only_the_end_of_a_long_log() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("console.log");
    let filler = "x".repeat(64 * 1024);

    std::fs::write(&path, format!("ShutdownSource2Logging\n{filler}\n")).unwrap();
    assert_eq!(ended_cleanly(&path), Some(false));

    std::fs::write(&path, format!("{filler}\n{CLEAN_TAIL}")).unwrap();
    assert_eq!(ended_cleanly(&path), Some(true));

    assert_eq!(ended_cleanly(&dir.path().join("missing.log")), None);
  }

  fn clean_log_written_at(path: &Path, written_at: DateTime<Utc>) {
    std::fs::write(path, CLEAN_TAIL).unwrap();
    std::fs::File::options()
      .write(true)
      .open(path)
      .unwrap()
      .set_modified(written_at.into())
      .unwrap();
  }

  #[test]
  fn the_previous_runs_shutdown_does_not_end_a_new_run() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("console.log");
    let started_at = Utc::now();

    clean_log_written_at(&path, started_at - chrono::Duration::seconds(60));
    assert!(!run_ended_cleanly(&path, started_at));

    clean_log_written_at(&path, started_at + chrono::Duration::seconds(60));
    assert!(run_ended_cleanly(&path, started_at));
  }

  #[test]
  fn a_running_game_or_a_missing_log_has_not_ended() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("console.log");
    let started_at = Utc::now() - chrono::Duration::seconds(60);

    assert!(!run_ended_cleanly(&path, started_at));
    std::fs::write(&path, "[Client] CL:  Connected\n").unwrap();
    assert!(!run_ended_cleanly(&path, started_at));
  }
}
