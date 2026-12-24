//! Frees caches that only earn their memory while work is going on.

use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

/// Calls `release` once nothing has touched the cache for `after`.
pub(crate) struct IdleRelease {
  after: Duration,
  release: fn(),
  due: Mutex<Option<Instant>>,
}

impl IdleRelease {
  pub(crate) const fn new(after: Duration, release: fn()) -> Self {
    Self {
      after,
      release,
      due: Mutex::new(None),
    }
  }

  /// Restarts the countdown. Call it after the cache was filled or read.
  pub(crate) fn touch(&'static self) {
    let waiting = self
      .due
      .lock()
      .unwrap_or_else(PoisonError::into_inner)
      .replace(Instant::now() + self.after)
      .is_some();
    if waiting {
      return;
    }
    let started = std::thread::Builder::new()
      .name("idle-release".into())
      .spawn(|| {
        while let Some(left) = self.time_left() {
          std::thread::sleep(left);
        }
        (self.release)();
      });
    if let Err(error) = started {
      log::warn!("Could not schedule a cache release: {error}");
      *self.due.lock().unwrap_or_else(PoisonError::into_inner) = None;
    }
  }

  /// Whether the cache was used again after its countdown ran out. A release
  /// that waited for a lock checks this once it has it.
  pub(crate) fn in_use(&self) -> bool {
    self
      .due
      .lock()
      .unwrap_or_else(PoisonError::into_inner)
      .is_some()
  }

  /// `None` once the countdown ran out, which also ends it.
  fn time_left(&self) -> Option<Duration> {
    let mut due = self.due.lock().unwrap_or_else(PoisonError::into_inner);
    let left = due
      .map(|due| due.saturating_duration_since(Instant::now()))
      .filter(|left| !left.is_zero());
    if left.is_none() {
      *due = None;
    }
    left
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::sync::mpsc;

  static RELEASED: Mutex<Option<mpsc::Sender<Instant>>> = Mutex::new(None);
  static CACHE: IdleRelease = IdleRelease::new(Duration::from_millis(80), || {
    if let Some(released) = &*RELEASED.lock().unwrap() {
      released.send(Instant::now()).unwrap();
    }
  });

  #[test]
  fn releases_once_after_the_last_use_and_again_after_a_later_one() {
    let (sender, released) = mpsc::channel();
    *RELEASED.lock().unwrap() = Some(sender);
    let wait = Duration::from_secs(10);

    CACHE.touch();
    std::thread::sleep(Duration::from_millis(40));
    let last_use = Instant::now();
    CACHE.touch();
    assert!(released.recv_timeout(wait).unwrap() >= last_use + CACHE.after);

    CACHE.touch();
    released.recv_timeout(wait).unwrap();
    assert!(released.try_recv().is_err());
  }
}
