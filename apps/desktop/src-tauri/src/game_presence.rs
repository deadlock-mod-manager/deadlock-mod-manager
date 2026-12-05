use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::{Arc, LazyLock, Mutex, PoisonError};

use crate::app_runtime::AppHandle;
use serde::Serialize;
use tauri::{Emitter, Manager};

pub(crate) use deadlock_discord_presence::GamePresenceWatcher;
use deadlock_discord_presence::{
  GameExitCallback, GamePhase, GameState, HeroDataStore, MatchEndCallback, PresenceBuildConfig,
  PresencePhase, PresenceStatusCallback, console_log_path,
};

use crate::commands::state::MANAGER;
use crate::errors::Error;

pub(crate) type DiscordState = deadlock_discord_presence::DiscordPresenceState;

#[repr(u8)]
#[derive(Clone, Copy, PartialEq, Eq)]
enum Status {
  Inactive = 0,
  Waiting = 1,
  Connecting = 2,
  Connected = 3,
  Error = 4,
}

impl Status {
  fn as_str(self) -> &'static str {
    match self {
      Status::Inactive => "inactive",
      Status::Waiting => "waiting",
      Status::Connecting => "connecting",
      Status::Connected => "connected",
      Status::Error => "error",
    }
  }

  fn from_phase(phase: PresencePhase) -> Self {
    match phase {
      PresencePhase::Waiting => Status::Waiting,
      PresencePhase::Connecting => Status::Connecting,
      PresencePhase::Connected => Status::Connected,
      PresencePhase::Error => Status::Error,
    }
  }

  fn from_u8(value: u8) -> Self {
    match value {
      value if value == Status::Waiting as u8 => Status::Waiting,
      value if value == Status::Connecting as u8 => Status::Connecting,
      value if value == Status::Connected as u8 => Status::Connected,
      value if value == Status::Error as u8 => Status::Error,
      _ => Status::Inactive,
    }
  }
}

static STATUS: LazyLock<AtomicU8> = LazyLock::new(|| AtomicU8::new(Status::Inactive as u8));
// Each start gets a fresh stop flag so a mode-switch restart can stop the old loop
// without racing the new one (they hold different Arcs).
static CURRENT_RUNNING: LazyLock<Mutex<Option<Arc<AtomicBool>>>> =
  LazyLock::new(|| Mutex::new(None));
// Desired inputs deciding whether — and in which mode — the single watcher runs.
static PRESENCE_DESIRED: AtomicBool = AtomicBool::new(false);
static MONITORING_DESIRED: AtomicBool = AtomicBool::new(false);
#[cfg(feature = "plugins")]
static PLUGIN_MONITORING_DESIRED: AtomicBool = AtomicBool::new(false);
// true = the running watcher has Discord Rich Presence active.
static CURRENT_PRESENCE_MODE: AtomicBool = AtomicBool::new(false);
// Serializes ensure_watcher so overlapping start/stop/restart requests (dev
// StrictMode, the presence + match-sync renderers) can't double-spawn watchers.
static COORDINATOR_LOCK: Mutex<()> = Mutex::new(());
static LATEST_PRESENCE_CONFIG: LazyLock<Mutex<Option<PresenceBuildConfig>>> =
  LazyLock::new(|| Mutex::new(None));
// None while no watcher runs: the activity is then unknown.
static OBSERVED_ACTIVITY: Mutex<Option<ObservedActivity>> = Mutex::new(None);
// The sync server rejects longer hero keys, and with them the whole status.
const MAX_HERO_KEY_LEN: usize = 64;

/// What squads may see of the game: the phase and, in a match, the hero. Nothing else.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameActivityDto {
  pub phase: &'static str,
  pub hero_key: Option<String>,
}

impl GameActivityDto {
  const UNKNOWN: &'static str = "unknown";
  const NOT_RUNNING: &'static str = "notRunning";

  fn unknown() -> Self {
    Self {
      phase: Self::UNKNOWN,
      hero_key: None,
    }
  }

  fn from_state(state: &GameState) -> Self {
    let (phase, in_match) = match state.phase {
      GamePhase::NotRunning => (Self::NOT_RUNNING, false),
      GamePhase::MainMenu => ("menu", false),
      GamePhase::Hideout | GamePhase::PartyHideout => ("hideout", false),
      GamePhase::InQueue => ("queue", false),
      // The intro still carries the previous match's hero until the new one is picked.
      GamePhase::MatchIntro => ("match", false),
      GamePhase::InMatch | GamePhase::PostMatch => ("match", true),
      // Watching someone else's match is not playing one.
      GamePhase::Spectating => (Self::UNKNOWN, false),
    };
    let hero_key = state
      .hero_key
      .clone()
      .filter(|key| in_match && !key.is_empty() && key.len() <= MAX_HERO_KEY_LEN);
    Self { phase, hero_key }
  }
}

struct ObservedActivity {
  activity: GameActivityDto,
  console_log: PathBuf,
  /// Log size when the game was first seen running. Without -condebug the log never
  /// changes, and the watcher's state is only its main-menu default or a past session.
  log_len_when_seen: Option<u64>,
}

impl ObservedActivity {
  fn snapshot(&self) -> GameActivityDto {
    let log_written = self
      .log_len_when_seen
      .is_some_and(|len| file_len(&self.console_log) != len);
    if self.activity.phase == GameActivityDto::NOT_RUNNING || log_written {
      self.activity.clone()
    } else {
      GameActivityDto::unknown()
    }
  }
}

fn file_len(path: &Path) -> u64 {
  std::fs::metadata(path).map(|m| m.len()).unwrap_or(0)
}

fn record_activity(console_log: &Path, state: &GameState) {
  let activity = GameActivityDto::from_state(state);
  let mut slot = OBSERVED_ACTIVITY
    .lock()
    .unwrap_or_else(PoisonError::into_inner);
  let log_len_when_seen = if activity.phase == GameActivityDto::NOT_RUNNING {
    None
  } else {
    slot
      .as_ref()
      .and_then(|observed| observed.log_len_when_seen)
      .or_else(|| Some(file_len(console_log)))
  };
  *slot = Some(ObservedActivity {
    activity,
    console_log: console_log.to_path_buf(),
    log_len_when_seen,
  });
}

fn clear_activity() {
  *OBSERVED_ACTIVITY
    .lock()
    .unwrap_or_else(PoisonError::into_inner) = None;
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GamePresenceStatusDto {
  pub watcher_active: bool,
  pub phase: String,
}

pub fn snapshot() -> GamePresenceStatusDto {
  let status = Status::from_u8(STATUS.load(Ordering::Relaxed));

  GamePresenceStatusDto {
    watcher_active: status != Status::Inactive,
    phase: status.as_str().to_string(),
  }
}

pub(crate) fn is_running() -> bool {
  CURRENT_RUNNING
    .lock()
    .map(|guard| guard.is_some())
    .unwrap_or(false)
}

fn emit_status(app_handle: Option<&AppHandle>) {
  if let Some(handle) = app_handle {
    let payload = snapshot();
    let _ = handle.emit("game-presence-status", &payload);
  }
}

pub(crate) fn set_phase_emit(app_handle: Option<&AppHandle>, phase: PresencePhase) {
  STATUS.store(Status::from_phase(phase) as u8, Ordering::Relaxed);
  emit_status(app_handle);
}

fn stop_current(app_handle: Option<&AppHandle>) {
  if let Ok(mut current) = CURRENT_RUNNING.lock()
    && let Some(flag) = current.take()
  {
    flag.store(false, Ordering::Relaxed);
  }
  clear_activity();
  STATUS.store(Status::Inactive as u8, Ordering::Relaxed);
  emit_status(app_handle);
}

pub(crate) fn resolve_game_path() -> Option<std::path::PathBuf> {
  let mut mod_manager = MANAGER.lock().ok()?;
  mod_manager.find_game().ok()
}

fn spawn_watcher(app_handle: &AppHandle, presence_enabled: bool) -> Result<(), Error> {
  let game_path = resolve_game_path().ok_or(Error::GameNotFound)?;
  let discord_presence = app_handle.state::<DiscordState>().inner().clone();
  let presence_config = LATEST_PRESENCE_CONFIG
    .lock()
    .ok()
    .and_then(|config| config.clone())
    .unwrap_or_default();

  let running = Arc::new(AtomicBool::new(true));
  if let Ok(mut current) = CURRENT_RUNNING.lock() {
    *current = Some(Arc::clone(&running));
  }
  CURRENT_PRESENCE_MODE.store(presence_enabled, Ordering::Relaxed);
  STATUS.store(Status::Waiting as u8, Ordering::Relaxed);
  emit_status(Some(app_handle));

  let status_app = app_handle.clone();
  let status_running = Arc::clone(&running);
  let status_callback: PresenceStatusCallback = Arc::new(move |phase| {
    if status_running.load(Ordering::Relaxed) {
      set_phase_emit(Some(&status_app), phase);
    }
  });
  let exit_app = app_handle.clone();
  let exit_running = Arc::clone(&running);
  let exit_callback: GameExitCallback = Arc::new(move || {
    if exit_running.load(Ordering::Relaxed) {
      crate::match_sync::on_game_exit(exit_app.clone());
    }
  });
  let match_end_running = Arc::clone(&running);
  let match_end_callback: MatchEndCallback = Arc::new(move |match_id| {
    if match_end_running.load(Ordering::Relaxed) {
      tauri::async_runtime::spawn(async move {
        if let Err(e) = crate::ingest_tool::report_ended_match(match_id).await {
          log::warn!("Reporting ended match {match_id} failed: {e}");
        }
      });
    }
  });
  let done_app = app_handle.clone();
  let done_flag = Arc::clone(&running);
  let observation_running = Arc::clone(&running);
  let console_log = console_log_path(&game_path);

  tauri::async_runtime::spawn(async move {
    let watcher = GamePresenceWatcher::new(
      game_path,
      running,
      discord_presence,
      Some(status_callback),
      presence_config,
    )
    .with_presence_enabled(presence_enabled)
    .with_game_exit_callback(exit_callback)
    .with_match_end_callback(match_end_callback)
    .with_game_state_callback(Arc::new(move |state, initial| {
      if !observation_running.load(Ordering::Relaxed) {
        return;
      }
      record_activity(&console_log, state);
      #[cfg(feature = "plugins")]
      crate::external_plugins::events::game::observe_state(state, initial);
      #[cfg(not(feature = "plugins"))]
      let _ = initial;
    }));
    watcher.run().await;

    // Only clear shared status if we are still the active watcher (not superseded
    // by a restart), otherwise we'd stomp the newer watcher's state.
    if let Ok(mut current) = CURRENT_RUNNING.lock()
      && current
        .as_ref()
        .is_some_and(|flag| Arc::ptr_eq(flag, &done_flag))
    {
      current.take();
      clear_activity();
      STATUS.store(Status::Inactive as u8, Ordering::Relaxed);
      emit_status(Some(&done_app));
    }
  });
  Ok(())
}

pub(crate) fn ensure_watcher(app_handle: &AppHandle) -> Result<(), Error> {
  if crate::runtime_environment::is_e2e_active() {
    PRESENCE_DESIRED.store(false, Ordering::Relaxed);
    MONITORING_DESIRED.store(false, Ordering::Relaxed);
    stop_current(Some(app_handle));
    return Ok(());
  }
  let _guard = COORDINATOR_LOCK
    .lock()
    .unwrap_or_else(std::sync::PoisonError::into_inner);
  let presence = PRESENCE_DESIRED.load(Ordering::Relaxed);
  let monitoring = MONITORING_DESIRED.load(Ordering::Relaxed);
  #[cfg(feature = "plugins")]
  let monitoring = monitoring || PLUGIN_MONITORING_DESIRED.load(Ordering::Relaxed);

  if !presence && !monitoring {
    stop_current(Some(app_handle));
    return Ok(());
  }

  let running = is_running();
  let mode_matches = CURRENT_PRESENCE_MODE.load(Ordering::Relaxed) == presence;
  if running && mode_matches {
    return Ok(());
  }
  if running {
    stop_current(Some(app_handle));
  }
  spawn_watcher(app_handle, presence)
}

#[cfg(feature = "plugins")]
pub(crate) fn set_plugin_monitoring(app_handle: &AppHandle, desired: bool) -> Result<(), Error> {
  let previous = PLUGIN_MONITORING_DESIRED.swap(desired, Ordering::Relaxed);
  if previous != desired || (desired && !is_running()) {
    ensure_watcher(app_handle)?;
  }
  Ok(())
}

#[cfg(feature = "match-sync")]
pub fn sync_monitoring_watcher(app_handle: &AppHandle) {
  MONITORING_DESIRED.store(
    crate::match_sync::should_monitor(app_handle),
    Ordering::Relaxed,
  );
  if let Err(e) = ensure_watcher(app_handle) {
    log::warn!("[GamePresence] Failed to start game-exit detection: {e}");
  }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GamePresenceHeroDto {
  pub codename: String,
  pub name: String,
  pub hideout_text: String,
}

#[tauri::command]
pub async fn get_game_presence_status() -> Result<GamePresenceStatusDto, Error> {
  Ok(snapshot())
}

/// Read-only: never starts the watcher, so the phase stays "unknown" while it is off.
#[tauri::command]
pub async fn get_game_activity() -> Result<GameActivityDto, Error> {
  Ok(
    OBSERVED_ACTIVITY
      .lock()
      .unwrap_or_else(PoisonError::into_inner)
      .as_ref()
      .map_or_else(GameActivityDto::unknown, ObservedActivity::snapshot),
  )
}

#[tauri::command]
pub async fn get_game_presence_heroes() -> Result<Vec<GamePresenceHeroDto>, Error> {
  let cache_dir = {
    let mut mod_manager = MANAGER.lock().unwrap();
    mod_manager
      .find_game()
      .ok()
      .map(|p| p.join("game").join("citadel"))
  };
  let cache_path = cache_dir
    .as_deref()
    .unwrap_or_else(|| std::path::Path::new("."));
  let mut hero_store = HeroDataStore::new(cache_path);
  // E2E worlds are offline; the built-in hero list is enough for the settings picker.
  if !crate::runtime_environment::is_e2e_active() {
    hero_store.load().await;
  }
  Ok(
    hero_store
      .heroes_detailed()
      .into_iter()
      .map(|(codename, name, hideout_text)| GamePresenceHeroDto {
        codename,
        name,
        hideout_text,
      })
      .collect(),
  )
}

#[tauri::command]
pub async fn start_game_presence_watcher(
  app_handle: AppHandle,
  presence_config: Option<PresenceBuildConfig>,
) -> Result<(), Error> {
  if let Some(config) = presence_config
    && let Ok(mut slot) = LATEST_PRESENCE_CONFIG.lock()
  {
    *slot = Some(config);
  }
  PRESENCE_DESIRED.store(true, Ordering::Relaxed);
  ensure_watcher(&app_handle)?;
  log::info!("Game presence watcher requested");
  Ok(())
}

#[tauri::command]
pub async fn stop_game_presence_watcher(app_handle: AppHandle) -> Result<(), Error> {
  PRESENCE_DESIRED.store(false, Ordering::Relaxed);
  // Stopping presence itself always succeeds; only a fallback restart into
  // detect-only mode (for match-sync monitoring) could fail here.
  if let Err(e) = ensure_watcher(&app_handle) {
    log::warn!("[GamePresence] Failed to restart in detect-only mode: {e}");
  }
  log::info!("Game presence watcher stop requested");
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;

  fn state(phase: GamePhase, hero_key: &str) -> GameState {
    GameState {
      phase,
      hero_key: Some(hero_key.to_string()),
      ..GameState::new()
    }
  }

  fn activity(phase: &'static str, hero_key: Option<&str>) -> GameActivityDto {
    GameActivityDto {
      phase,
      hero_key: hero_key.map(str::to_string),
    }
  }

  #[test]
  fn maps_every_game_phase_and_keeps_the_hero_only_in_a_match() {
    let cases = [
      (GamePhase::NotRunning, activity("notRunning", None)),
      (GamePhase::MainMenu, activity("menu", None)),
      (GamePhase::Hideout, activity("hideout", None)),
      (GamePhase::PartyHideout, activity("hideout", None)),
      (GamePhase::InQueue, activity("queue", None)),
      (GamePhase::MatchIntro, activity("match", None)),
      (GamePhase::InMatch, activity("match", Some("haze"))),
      (GamePhase::PostMatch, activity("match", Some("haze"))),
      (GamePhase::Spectating, activity("unknown", None)),
    ];
    for (phase, expected) in cases {
      assert_eq!(
        GameActivityDto::from_state(&state(phase, "haze")),
        expected,
        "{phase:?}"
      );
    }
  }

  #[test]
  fn drops_a_hero_key_the_sync_server_would_reject() {
    let too_long = "x".repeat(MAX_HERO_KEY_LEN + 1);
    for key in ["", too_long.as_str()] {
      assert_eq!(
        GameActivityDto::from_state(&state(GamePhase::InMatch, key)).hero_key,
        None
      );
    }
  }

  #[test]
  fn reports_unknown_until_the_console_log_changes_after_the_game_is_seen() {
    let dir = tempfile::tempdir().unwrap();
    let log = dir.path().join("console.log");
    std::fs::write(&log, "past session\n").unwrap();
    let observed = ObservedActivity {
      activity: activity("match", Some("haze")),
      console_log: log.clone(),
      log_len_when_seen: Some(file_len(&log)),
    };

    assert_eq!(observed.snapshot(), GameActivityDto::unknown());
    std::fs::write(&log, "past session\nthis session\n").unwrap();
    assert_eq!(observed.snapshot(), activity("match", Some("haze")));
  }
}
