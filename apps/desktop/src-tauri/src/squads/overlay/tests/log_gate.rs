use super::*;

#[test]
fn a_lasting_removal_failure_is_logged_once_per_interval() {
  let start = std::time::Instant::now();
  assert!(failure_log_due(None, start));
  assert!(!failure_log_due(
    Some(start),
    start + std::time::Duration::from_secs(1)
  ));
  assert!(failure_log_due(Some(start), start + FAILURE_LOG_EVERY));
}
