//! Keeps the reception poll, the hideout retry and the matchmaking guard from
//! repeating the same overlay line in the log.

use std::collections::BTreeMap;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

/// The last outcome logged per map file, so a wait the reception poll and the
/// hideout retry repeat is logged once.
static LOGGED: Mutex<BTreeMap<&'static str, String>> = Mutex::new(BTreeMap::new());

pub(super) const REMOVAL: &str = "removal";

/// The matchmaking guard retries a failed removal every few hundred
/// milliseconds; a failure that lasts is logged this often.
pub(super) const FAILURE_LOG_EVERY: Duration = Duration::from_secs(30);

pub(super) static PATH_FAILURE_LOGGED: Mutex<Option<Instant>> = Mutex::new(None);
pub(super) static GUARD_FAILURE_LOGGED: Mutex<Option<Instant>> = Mutex::new(None);

/// Logs `outcome` for `subject`, a map file or the removal, unless it was the last one logged.
pub(super) fn log_outcome(subject: &'static str, outcome: &str) {
  let mut logged = LOGGED.lock().unwrap_or_else(PoisonError::into_inner);
  if logged.get(subject).map(String::as_str) != Some(outcome) {
    log::info!("Squads overlay {subject} {outcome}");
    logged.insert(subject, outcome.to_string());
  }
}

/// A later outcome of `subject` is logged even when it repeats an earlier one.
pub(super) fn forget_logged(subject: &'static str) {
  LOGGED
    .lock()
    .unwrap_or_else(PoisonError::into_inner)
    .remove(subject);
}

pub(super) fn failure_log_due(last: Option<Instant>, now: Instant) -> bool {
  last.is_none_or(|at| now.duration_since(at) >= FAILURE_LOG_EVERY)
}

/// Whether a failure may be logged now, taking the slot when it may.
pub(super) fn take_failure_log(slot: &Mutex<Option<Instant>>) -> bool {
  let mut last = slot.lock().unwrap_or_else(PoisonError::into_inner);
  let now = Instant::now();
  let due = failure_log_due(*last, now);
  if due {
    *last = Some(now);
  }
  due
}
