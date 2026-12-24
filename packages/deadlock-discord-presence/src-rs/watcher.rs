use crate::config::{PresenceBuildConfig, PresencePhaseKey};
use crate::hero_data::HeroDataStore;
use crate::log_parser::LogParser;
use crate::presence_builder::{build_presence, phase_key};
use crate::state::{GameState, now_epoch};
use crate::{DiscordActivity, DiscordError, DiscordPresenceState};
use std::ffi::OsStr;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, PoisonError, RwLock};
use std::time::{Duration, Instant};

const POLL_INTERVAL_MS: u64 = 1500;
const IDLE_POLL_INTERVAL_MS: u64 = 5000;
/// Unchanged activities are sent again at this interval, which is how a restarted
/// Discord gets the status back.
const PRESENCE_RESEND_INTERVAL: Duration = Duration::from_secs(15);
const RESYNC_MAX_BYTES: u64 = 10 * 1024 * 1024;
const PROCESS_NAMES: &[&str] = &["project8.exe", "deadlock.exe", "project8"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PresencePhase {
    Waiting,
    Connecting,
    Connected,
    Error,
}

pub type PresenceStatusCallback = Arc<dyn Fn(PresencePhase) + Send + Sync>;
/// Whether the game runs, by the host's own process scan.
pub type GameRunningProbe = Arc<dyn Fn() -> bool + Send + Sync>;
pub type GameExitCallback = Arc<dyn Fn() + Send + Sync>;
/// Called with the match id when a match's lobby closes while the watcher is following the log.
pub type MatchEndCallback = Arc<dyn Fn(u64) + Send + Sync>;
/// `initial` distinguishes current state recovered at watcher startup from a
/// newly observed transition. Observers run independently of Discord updates.
pub type GameStateCallback = Arc<dyn Fn(&GameState, bool) + Send + Sync>;
/// Settings a running watcher picks up on its next poll.
pub type SharedPresenceConfig = Arc<RwLock<PresenceBuildConfig>>;

pub struct GamePresenceWatcher {
    game_path: PathBuf,
    console_log_path: PathBuf,
    running: Arc<AtomicBool>,
    discord_presence: DiscordPresenceState,
    status_callback: Option<PresenceStatusCallback>,
    presence_config: SharedPresenceConfig,
    game_running: GameRunningProbe,
    // When false, poll game state only (no Discord activity) — lets match-sync reuse
    // this watcher for game-exit detection without turning on Rich Presence.
    presence_enabled: bool,
    on_game_exit: Option<GameExitCallback>,
    on_game_state: Option<GameStateCallback>,
    on_match_end: Option<MatchEndCallback>,
}

impl GamePresenceWatcher {
    pub fn new(
        game_path: PathBuf,
        running: Arc<AtomicBool>,
        discord_presence: DiscordPresenceState,
        status_callback: Option<PresenceStatusCallback>,
        presence_config: SharedPresenceConfig,
        game_running: GameRunningProbe,
    ) -> Self {
        let console_log_path = game_path.join("game").join("citadel").join("console.log");
        Self {
            game_path,
            console_log_path,
            running,
            discord_presence,
            status_callback,
            presence_config,
            game_running,
            presence_enabled: true,
            on_game_exit: None,
            on_game_state: None,
            on_match_end: None,
        }
    }

    pub fn with_presence_enabled(mut self, enabled: bool) -> Self {
        self.presence_enabled = enabled;
        self
    }

    pub fn with_game_exit_callback(mut self, callback: GameExitCallback) -> Self {
        self.on_game_exit = Some(callback);
        self
    }

    pub fn with_game_state_callback(mut self, callback: GameStateCallback) -> Self {
        self.on_game_state = Some(callback);
        self
    }

    pub fn with_match_end_callback(mut self, callback: MatchEndCallback) -> Self {
        self.on_match_end = Some(callback);
        self
    }

    fn report_ended_match(&self, parser: &mut LogParser) {
        if let Some(match_id) = parser.take_ended_match()
            && let Some(callback) = &self.on_match_end
        {
            callback(match_id);
        }
    }

    fn observe_state(&self, state: &GameState, initial: &mut bool) {
        if let Some(callback) = &self.on_game_state {
            callback(state, *initial);
        }
        *initial = false;
    }

    pub async fn run(&self) {
        let cache_dir = self.game_path.join("game").join("citadel");
        let mut hero_store = HeroDataStore::new(&cache_dir);
        hero_store.load().await;

        let mut state = GameState::new();
        let mut initial_observation = true;
        let mut parser = LogParser::new();
        let mut last_offset: u64 = 0;
        let mut game_was_running = false;
        let mut publisher = PresencePublisher::default();

        log::debug!("Watcher started discord_enabled={}", self.presence_enabled);

        while self.running.load(Ordering::Relaxed) {
            let game_running =
                (self.game_running)() || is_recent_log_active(&self.console_log_path);

            if game_running && !game_was_running {
                game_was_running = true;
                state.session_start_time = Some(now_epoch());
                state.enter_main_menu();

                resync(
                    &self.console_log_path,
                    &mut parser,
                    &mut state,
                    &hero_store,
                    &mut last_offset,
                );
                last_offset = file_size(&self.console_log_path);
                log::info!(
                    "Deadlock detected discord_enabled={} console_log_bytes={last_offset}",
                    self.presence_enabled
                );
                self.observe_state(&state, &mut initial_observation);
            } else if !game_running {
                if game_was_running {
                    log::info!("Deadlock closed");
                    game_was_running = false;
                    // The game can log a match's end and exit within one poll. A log that
                    // shrank was rewritten, so its lines aren't the tail of this session.
                    if file_size(&self.console_log_path) >= last_offset
                        && let Some(rest) =
                            read_new_content(&self.console_log_path, &mut last_offset)
                    {
                        for line in rest.lines().map(str::trim).filter(|l| !l.is_empty()) {
                            parser.process_line(line, &mut state, &hero_store);
                            self.report_ended_match(&mut parser);
                        }
                    }
                    parser.reset_tracking();
                    state.reset();
                    if self.presence_enabled
                        && let Err(error) = self.discord_presence.disconnect().await
                    {
                        log::debug!("[GamePresence] Discord disconnect skipped: {error}");
                    }
                    self.emit_phase(PresencePhase::Waiting);
                    if let Some(callback) = &self.on_game_exit {
                        callback();
                    }
                    publisher = PresencePublisher::default();
                    last_offset = 0;
                }
                self.observe_state(&state, &mut initial_observation);
                tokio::time::sleep(tokio::time::Duration::from_millis(IDLE_POLL_INTERVAL_MS)).await;
                continue;
            }

            let current_size = file_size(&self.console_log_path);
            if current_size < last_offset {
                last_offset = 0;
                resync(
                    &self.console_log_path,
                    &mut parser,
                    &mut state,
                    &hero_store,
                    &mut last_offset,
                );
                if let Some(callback) = &self.on_game_state {
                    callback(&state, true);
                }
            }

            if let Some(new_content) = read_new_content(&self.console_log_path, &mut last_offset) {
                for line in new_content.lines() {
                    let trimmed = line.trim();
                    if !trimmed.is_empty() {
                        if parser.process_line(trimmed, &mut state, &hero_store) {
                            self.observe_state(&state, &mut initial_observation);
                        }
                        self.report_ended_match(&mut parser);
                    }
                }
            }

            if self.presence_enabled {
                self.publish(&mut publisher, &state, &hero_store).await;
            }

            tokio::time::sleep(tokio::time::Duration::from_millis(POLL_INTERVAL_MS)).await;
        }

        if self.presence_enabled
            && let Err(error) = self.discord_presence.disconnect().await
        {
            log::debug!("[GamePresence] Discord disconnect skipped: {error}");
        }
        log::debug!("Watcher stopped discord_enabled={}", self.presence_enabled);
    }

    async fn publish(
        &self,
        publisher: &mut PresencePublisher,
        state: &GameState,
        hero_store: &HeroDataStore,
    ) {
        let activity = {
            let config = self
                .presence_config
                .read()
                .unwrap_or_else(PoisonError::into_inner);
            build_presence(state, hero_store, &config, publisher.random_seed(state))
        };
        let Some(activity) = activity else {
            if publisher.last_attempt.is_some()
                && let Err(error) = self.discord_presence.clear_activity().await
            {
                log::debug!("[GamePresence] Discord clear skipped: {error}");
            }
            *publisher = PresencePublisher::default();
            return;
        };
        if !publisher.is_due(&activity, Instant::now()) {
            return;
        }

        if publisher.outcome.is_none() {
            self.emit_phase(PresencePhase::Connecting);
        }
        let outcome = self.discord_presence.set_activity(activity.clone()).await;
        publisher.last_attempt = Some((activity, Instant::now()));
        if publisher.outcome.as_ref() == Some(&outcome) {
            return;
        }
        match &outcome {
            Ok(()) => self.emit_phase(PresencePhase::Connected),
            Err(error) => {
                log::warn!(
                    "Discord presence update failed phase={:?} error={error}",
                    state.phase
                );
                self.emit_phase(PresencePhase::Error);
            }
        }
        publisher.outcome = Some(outcome);
    }

    fn emit_phase(&self, phase: PresencePhase) {
        if let Some(callback) = &self.status_callback {
            callback(phase);
        }
    }
}

#[derive(Default)]
struct PresencePublisher {
    last_attempt: Option<(DiscordActivity, Instant)>,
    outcome: Option<Result<(), DiscordError>>,
    phase: Option<PresencePhaseKey>,
    phase_seed: u64,
}

impl PresencePublisher {
    /// Random text keeps its choice until the phase changes.
    fn random_seed(&mut self, state: &GameState) -> u64 {
        let phase = phase_key(state);
        if self.phase != phase {
            self.phase = phase;
            self.phase_seed = now_epoch().to_bits();
        }
        self.phase_seed
    }

    fn is_due(&self, activity: &DiscordActivity, now: Instant) -> bool {
        self.last_attempt.as_ref().is_none_or(|(sent, at)| {
            sent != activity || now.duration_since(*at) >= PRESENCE_RESEND_INTERVAL
        })
    }
}

/// The `console.log` path this watcher itself checks, derived from the install dir.
pub fn console_log_path(game_path: &Path) -> PathBuf {
    game_path.join("game").join("citadel").join("console.log")
}

/// Exposed so other consumers can check without duplicating the process-name list.
pub fn is_game_running(sys: &mut sysinfo::System, console_log_path: &Path) -> bool {
    sys.refresh_processes_specifics(
        sysinfo::ProcessesToUpdate::All,
        true,
        sysinfo::ProcessRefreshKind::nothing(),
    );
    for proc_name in PROCESS_NAMES {
        if sys
            .processes_by_exact_name(OsStr::new(proc_name))
            .next()
            .is_some()
        {
            return true;
        }
    }
    is_recent_log_active(console_log_path)
}

#[cfg(target_os = "windows")]
fn is_recent_log_active(_path: &Path) -> bool {
    false
}

#[cfg(not(target_os = "windows"))]
fn is_recent_log_active(path: &Path) -> bool {
    let Ok(metadata) = std::fs::metadata(path) else {
        return false;
    };
    let Ok(modified) = metadata.modified() else {
        return false;
    };
    modified
        .elapsed()
        .is_ok_and(|age| age <= std::time::Duration::from_secs(60))
}

fn file_size(path: &Path) -> u64 {
    std::fs::metadata(path).map(|m| m.len()).unwrap_or(0)
}

fn read_new_content(path: &Path, last_offset: &mut u64) -> Option<String> {
    let mut file = std::fs::File::open(path).ok()?;
    let current_len = file.metadata().ok()?.len();

    if current_len < *last_offset {
        *last_offset = 0;
    }
    if current_len <= *last_offset {
        return None;
    }

    file.seek(SeekFrom::Start(*last_offset)).ok()?;
    let to_read = (current_len - *last_offset) as usize;
    let mut buf = vec![0u8; to_read];
    file.read_exact(&mut buf).ok()?;
    *last_offset = current_len;

    Some(String::from_utf8_lossy(&buf).into_owned())
}

fn resync(
    path: &Path,
    parser: &mut LogParser,
    state: &mut GameState,
    hero_store: &HeroDataStore,
    last_offset: &mut u64,
) {
    if !path.exists() {
        return;
    }
    let Ok(file_len) = std::fs::metadata(path).map(|m| m.len()) else {
        return;
    };
    let read_start = file_len.saturating_sub(RESYNC_MAX_BYTES);

    let result = (|| -> Result<(), Box<dyn std::error::Error>> {
        let mut file = std::fs::File::open(path)?;
        file.seek(SeekFrom::Start(read_start))?;

        let bytes_to_read = (file_len - read_start) as usize;
        let mut buf = vec![0u8; bytes_to_read];
        file.read_exact(&mut buf)?;

        let content_start = if read_start > 0 {
            buf.iter()
                .position(|&b| b == b'\n')
                .map(|pos| pos + 1)
                .unwrap_or(0)
        } else {
            0
        };

        let content = String::from_utf8_lossy(&buf[content_start..]).into_owned();

        for line in content.lines() {
            let trimmed = line.trim();
            if !trimmed.is_empty() {
                parser.process_line(trimmed, state, hero_store);
            }
        }
        // Matches that ended before the watcher caught up are not reported.
        parser.take_ended_match();
        *last_offset = file_len;
        log::debug!("Resynced console log bytes={bytes_to_read} offset={read_start}");
        Ok(())
    })();

    if let Err(e) = result {
        log::warn!("[GamePresence] Resync error: {e}");
    }
}

#[cfg(test)]
fn now_epoch_for_test() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos()
}

#[cfg(test)]
mod tests {
    use super::{PRESENCE_RESEND_INTERVAL, PresencePublisher, read_new_content};
    use crate::config::PresenceBuildConfig;
    use crate::hero_data::HeroDataStore;
    use crate::presence_builder::build_presence;
    use crate::state::GameState;
    use std::path::{Path, PathBuf};
    use std::time::Instant;

    #[test]
    fn resends_an_unchanged_activity_so_a_restarted_discord_gets_it() {
        let mut state = GameState::new();
        state.enter_main_menu();
        let activity = build_presence(
            &state,
            &HeroDataStore::new(Path::new(".")),
            &PresenceBuildConfig::default(),
            0,
        )
        .expect("presence should be built");
        let sent_at = Instant::now();
        let publisher = PresencePublisher {
            last_attempt: Some((activity.clone(), sent_at)),
            outcome: Some(Ok(())),
            ..PresencePublisher::default()
        };

        assert!(!publisher.is_due(&activity, sent_at));
        assert!(publisher.is_due(&activity, sent_at + PRESENCE_RESEND_INTERVAL));
    }

    #[test]
    fn read_new_content_tolerates_invalid_utf8() {
        let path = temp_console_log_path();
        std::fs::write(&path, [b'v', b'a', b'l', b'i', b'd', 0xff])
            .expect("test console log should be writable");
        let mut offset = 0;

        let content = read_new_content(&path, &mut offset).expect("content should be readable");

        assert!(content.contains("valid"));
        assert_eq!(offset, 6);
        let _ = std::fs::remove_file(path);
    }

    fn temp_console_log_path() -> PathBuf {
        let unique = format!(
            "deadlock_presence_test_{}_{}.log",
            std::process::id(),
            super::now_epoch_for_test()
        );
        std::env::temp_dir().join(unique)
    }
}
