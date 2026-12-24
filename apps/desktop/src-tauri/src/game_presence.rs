use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::{Arc, LazyLock, Mutex, PoisonError};

use crate::app_runtime::AppHandle;
use serde::Serialize;
use tauri::{Emitter, Manager};
use ts_rs::TS;

pub(crate) use deadlock_discord_presence::GamePresenceWatcher;
use deadlock_discord_presence::{
  DiscordActivity, GameExitCallback, GamePhase, GameState, HeroDataStore, MatchEndCallback,
  PresenceBuildConfig, PresencePhase, PresencePhaseKey, PresenceStatusCallback,
  SharedPresenceConfig, console_log_path, preview_presence,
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
static PRESENCE_CONFIG: LazyLock<SharedPresenceConfig> =
  LazyLock::new(SharedPresenceConfig::default);
// None while no watcher runs: the activity is then unknown.
static OBSERVED_ACTIVITY: Mutex<Option<ObservedActivity>> = Mutex::new(None);
// The sync server rejects longer hero keys, and with them the whole status.
const MAX_HERO_KEY_LEN: usize = 64;

/// Where the player is, as squads may see it. `Unknown` while the game watcher
/// is off or the console log is not written (no `-condebug`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum GameActivityPhase {
  NotRunning,
  Menu,
  Hideout,
  Queue,
  Match,
  Unknown,
}

/// What squads may see of the game: the phase and, in a match, the hero. Nothing else.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct GameActivityDto {
  pub phase: GameActivityPhase,
  pub hero_key: Option<String>,
}

impl GameActivityDto {
  fn unknown() -> Self {
    Self {
      phase: GameActivityPhase::Unknown,
      hero_key: None,
    }
  }

  fn from_state(state: &GameState) -> Self {
    let (phase, in_match) = match state.phase {
      GamePhase::NotRunning => (GameActivityPhase::NotRunning, false),
      GamePhase::MainMenu => (GameActivityPhase::Menu, false),
      GamePhase::Hideout | GamePhase::PartyHideout => (GameActivityPhase::Hideout, false),
      GamePhase::InQueue => (GameActivityPhase::Queue, false),
      // The intro still carries the previous match's hero until the new one is picked.
      GamePhase::MatchIntro => (GameActivityPhase::Match, false),
      GamePhase::InMatch | GamePhase::PostMatch => (GameActivityPhase::Match, true),
      // Watching someone else's match is not playing one.
      GamePhase::Spectating => (GameActivityPhase::Unknown, false),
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
}

impl ObservedActivity {
  /// Without -condebug the log is a past session's, and the watcher's state is
  /// only its main-menu default or that session's.
  fn snapshot(&self, log_is_current: impl FnOnce(&Path) -> bool) -> GameActivityDto {
    if self.activity.phase == GameActivityPhase::NotRunning || log_is_current(&self.console_log) {
      self.activity.clone()
    } else {
      GameActivityDto::unknown()
    }
  }
}

fn record_activity(console_log: &Path, state: &GameState) {
  *OBSERVED_ACTIVITY
    .lock()
    .unwrap_or_else(PoisonError::into_inner) = Some(ObservedActivity {
    activity: GameActivityDto::from_state(state),
    console_log: console_log.to_path_buf(),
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
      Arc::clone(&PRESENCE_CONFIG),
      Arc::new(crate::game_watch::is_running),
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
  if !crate::runtime_environment::owns_host_integrations() {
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
      .map_or_else(GameActivityDto::unknown, |observed| {
        observed.snapshot(crate::game_session::current_run_log)
      }),
  )
}

static SETTINGS_HERO_STORE: tokio::sync::OnceCell<HeroDataStore> =
  tokio::sync::OnceCell::const_new();

async fn settings_hero_store() -> &'static HeroDataStore {
  SETTINGS_HERO_STORE
    .get_or_init(|| async {
      let cache_dir = resolve_game_path().map(|path| path.join("game").join("citadel"));
      let mut hero_store = HeroDataStore::new(cache_dir.as_deref().unwrap_or(Path::new(".")));
      if crate::runtime_environment::is_e2e_active() {
        // E2E worlds are offline and seed this cache with embedded portraits.
        hero_store.load_cached();
      } else {
        hero_store.load().await;
      }
      hero_store
    })
    .await
}

#[tauri::command]
pub async fn get_game_presence_heroes() -> Result<Vec<GamePresenceHeroDto>, Error> {
  Ok(
    settings_hero_store()
      .await
      .heroes()
      .into_iter()
      .map(|(codename, name)| GamePresenceHeroDto { codename, name })
      .collect(),
  )
}

/// Renders the status without sending it to Discord.
#[tauri::command]
pub async fn preview_game_presence(
  presence_config: PresenceBuildConfig,
  phase: PresencePhaseKey,
  hero: String,
) -> Result<Option<DiscordActivity>, Error> {
  Ok(preview_presence(
    phase,
    &hero,
    settings_hero_store().await,
    &presence_config,
  ))
}

/// Also applies new settings to a watcher that is already running, which keeps its timers.
#[tauri::command]
pub async fn start_game_presence_watcher(
  app_handle: AppHandle,
  presence_config: PresenceBuildConfig,
) -> Result<(), Error> {
  *PRESENCE_CONFIG
    .write()
    .unwrap_or_else(PoisonError::into_inner) = presence_config;
  PRESENCE_DESIRED.store(true, Ordering::Relaxed);
  ensure_watcher(&app_handle)
}

#[tauri::command]
pub async fn stop_game_presence_watcher(app_handle: AppHandle) -> Result<(), Error> {
  PRESENCE_DESIRED.store(false, Ordering::Relaxed);
  // Stopping presence itself always succeeds; only a fallback restart into
  // detect-only mode (for match-sync monitoring) could fail here.
  if let Err(e) = ensure_watcher(&app_handle) {
    log::warn!("[GamePresence] Failed to restart in detect-only mode: {e}");
  }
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

  fn activity(phase: GameActivityPhase, hero_key: Option<&str>) -> GameActivityDto {
    GameActivityDto {
      phase,
      hero_key: hero_key.map(str::to_string),
    }
  }

  #[test]
  fn maps_every_game_phase_and_keeps_the_hero_only_in_a_match() {
    let cases = [
      (
        GamePhase::NotRunning,
        activity(GameActivityPhase::NotRunning, None),
      ),
      (GamePhase::MainMenu, activity(GameActivityPhase::Menu, None)),
      (
        GamePhase::Hideout,
        activity(GameActivityPhase::Hideout, None),
      ),
      (
        GamePhase::PartyHideout,
        activity(GameActivityPhase::Hideout, None),
      ),
      (GamePhase::InQueue, activity(GameActivityPhase::Queue, None)),
      (
        GamePhase::MatchIntro,
        activity(GameActivityPhase::Match, None),
      ),
      (
        GamePhase::InMatch,
        activity(GameActivityPhase::Match, Some("haze")),
      ),
      (
        GamePhase::PostMatch,
        activity(GameActivityPhase::Match, Some("haze")),
      ),
      (
        GamePhase::Spectating,
        activity(GameActivityPhase::Unknown, None),
      ),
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
  fn reports_unknown_until_the_running_game_writes_the_console_log() {
    let observed = ObservedActivity {
      activity: activity(GameActivityPhase::Match, Some("haze")),
      console_log: PathBuf::from("console.log"),
    };
    assert_eq!(observed.snapshot(|_| false), GameActivityDto::unknown());
    assert_eq!(
      observed.snapshot(|_| true),
      activity(GameActivityPhase::Match, Some("haze"))
    );

    let closed = ObservedActivity {
      activity: activity(GameActivityPhase::NotRunning, None),
      console_log: PathBuf::from("console.log"),
    };
    assert_eq!(
      closed.snapshot(|_| false),
      activity(GameActivityPhase::NotRunning, None)
    );
  }
}
