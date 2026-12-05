//! Reads the match currently being played out of the game's `console.log`.
//!
//! Deadlock logs a line when it joins a lobby and another when that lobby goes
//! away, so the newest `created` without a matching `destroyed` is the live match:
//!
//! ```text
//! 12:03:37 Lobby 174072581626958477 for Match 96996563 created
//! 12:35:54 Lobby 174072581626958477 for Match 96996563 destroyed
//! ```
//!
//! This needs `-condebug`, which the app already passes when launching the game.
//!
//! With the live bridge HUD mod installed, the same log also carries the
//! scoreboard; [`crate::live_bridge::protocol`] reads those lines.

use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::SystemTime;

use chrono::Local;
use regex::Regex;
use serde::Serialize;
use ts_rs::TS;

use crate::live_bridge::protocol::{self, BridgeLine, BridgeState, LiveScoreboard};

pub mod guard;

/// Where the match is. The game logs its state as it moves through them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum GamePhase {
  /// From joining the lobby until the zipline.
  Pregame,
  InProgress,
  /// Any later state, e.g. the post-game screen.
  Ended,
}

impl GamePhase {
  fn from_state(name: &str) -> Self {
    match name {
      "WaitingForPlayersToJoin"
      | "HeroSelection"
      | "MatchIntro"
      | "WaitForMapToLoad"
      | "PreGameWait" => Self::Pregame,
      "GameInProgress" => Self::InProgress,
      _ => Self::Ended,
    }
  }
}

/// Whether the player may be in matchmaking or in a match it found. Next-match
/// skins stay off while it is anything but `Idle`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum MatchmakingGuard {
  Idle,
  /// Queued, or in a match this client did not start, until back in the hideout.
  Active,
  /// In a party someone else leads: its matches start without a line in this
  /// client's log, so the skins stay off until the player leaves it.
  Member,
  /// The log cannot tell: missing, unreadable, or left from an earlier run
  /// because the running game does not write it.
  #[default]
  Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, rename_all = "camelCase")]
#[serde(rename_all = "camelCase")]
pub struct LiveMatch {
  /// Both ids exceed `Number.MAX_SAFE_INTEGER`, so they cross the bridge as text.
  pub match_id: String,
  pub lobby_id: String,
  pub phase: GamePhase,
}

/// A match whose lobby has closed, with the board the bridge last showed for
/// it. The hideout runs the same top bar, so the live board cannot hold it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, rename_all = "camelCase")]
#[serde(rename_all = "camelCase")]
pub struct FinishedMatch {
  pub match_id: String,
  pub scoreboard: LiveScoreboard,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[ts(export, rename_all = "camelCase")]
#[serde(rename_all = "camelCase")]
pub struct LiveMatchStatus {
  /// False when the game never ran with `-condebug`; without the log there is
  /// nothing to read and the UI says so instead of waiting forever.
  pub console_log_available: bool,
  /// When the player started matchmaking, in Unix milliseconds. `None` when
  /// not sitting in the queue.
  #[ts(type = "number | null")]
  pub queued_since: Option<i64>,
  pub current: Option<LiveMatch>,
  /// Matches played this session, which deadlock-api may not have ingested yet.
  pub recent_match_ids: Vec<String>,
  /// What the live bridge mod last reported. `None` until it reports, so the
  /// UI can tell a missing mod from a match that has not started.
  pub scoreboard: Option<LiveScoreboard>,
  /// The match played last, until matchmaking starts again.
  pub last_match: Option<FinishedMatch>,
  pub matchmaking: MatchmakingGuard,
}

fn console_log_path(game_path: &Path) -> PathBuf {
  game_path.join("game").join("citadel").join("console.log")
}

static GAME_PATH: LazyLock<Mutex<Option<PathBuf>>> = LazyLock::new(Mutex::default);

/// The install behind the console log, resolved at most once per app run.
///
/// Resolving it walks the Steam library folders behind the global mod-manager
/// lock, which is far more than a poll running every couple of seconds should
/// cost - and it would contend with whatever the mod library is doing. The
/// install does not move while the app is open, so it is only looked up again
/// once the directory stops being there.
pub fn cached_game_path(resolve: impl FnOnce() -> Option<PathBuf>) -> Option<PathBuf> {
  let mut cached = GAME_PATH.lock().ok()?;
  if cached.as_deref().is_some_and(|path| !path.is_dir()) {
    *cached = None;
  }
  if cached.is_none() {
    *cached = resolve();
  }
  cached.clone()
}

static GAME_RUNNING_SINCE: LazyLock<Mutex<Option<SystemTime>>> = LazyLock::new(Mutex::default);

/// Records whether the game runs, from the process scans the app already does.
/// `started` is the process start when the OS tells it; otherwise the first
/// scan that saw the game stands in.
pub fn note_game_running(running: bool, started: Option<SystemTime>) {
  let mut since = GAME_RUNNING_SINCE
    .lock()
    .unwrap_or_else(|error| error.into_inner());
  *since = running.then(|| started.or(*since).unwrap_or_else(SystemTime::now));
}

fn game_running_since() -> Option<SystemTime> {
  *GAME_RUNNING_SINCE
    .lock()
    .unwrap_or_else(|error| error.into_inner())
}

/// Without `-condebug` the game leaves the log of an earlier run in place,
/// which would read as "not in matchmaking".
fn written_by_running_game(path: &Path, since: Option<SystemTime>) -> bool {
  let modified = std::fs::metadata(path)
    .and_then(|metadata| metadata.modified())
    .ok();
  written_since(since, modified)
}

fn written_since(game_started: Option<SystemTime>, modified: Option<SystemTime>) -> bool {
  matches!((game_started, modified), (Some(started), Some(modified)) if modified >= started)
}

/// Matches from this session are worth remembering even after the lobby closes:
/// deadlock-api ingests with a day of delay, so they are exactly the ones its
/// history is missing.
const RECENT_LIMIT: usize = 20;

/// How far matchmaking got, for [`MatchmakingGuard`].
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
enum Matchmaking {
  #[default]
  Off,
  Queued,
  /// A lobby this client did not start exists. Only the hideout loading after
  /// it ends this: the queue's stop lines may come as the match is found.
  Matched,
}

/// The player's party, from the party messages this client sends. A member's
/// queue and match-found states reach it without a log line.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
enum Party {
  #[default]
  Solo,
  Leader,
  /// Joined someone's party, or sent a party message without a create or join
  /// this run, so whoever leads it is unknown.
  Member,
}

impl Party {
  /// The party after the GC message `name` (without `k_EMsg`), which the
  /// client sent or, when `sent` is false, received.
  fn after_message(self, sent: bool, name: &str) -> Self {
    // Guild invites, not parties.
    if name.contains("Cabal") {
      return self;
    }
    match (sent, name) {
      (_, "ClientToGCPartyLeave" | "GCLeaveParty" | "GCKickFromParty") => Self::Solo,
      (
        true,
        "ClientToGCPartyJoin"
        | "ClientToGCPartyJoinViaCode"
        | "GCPartyInviteResponse"
        | "GCLobbyInviteResponse",
      ) => Self::Member,
      // Only the leader starts a party's match or invites into it.
      (
        true,
        "ClientToGCPartyCreate" | "ClientToGCPartyStartMatch" | "ClientToGCPartyInviteUser",
      ) => Self::Leader,
      (false, "GCToClientPartyEvent") if self != Self::Leader => Self::Member,
      (true, _) => match name.strip_prefix("ClientToGCParty") {
        Some(rest) if rest.starts_with("Join") => Self::Member,
        Some(_) if self == Self::Solo => Self::Member,
        _ => self,
      },
      _ => self,
    }
  }
}

/// What the log says the player is doing right now.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LivePhase {
  /// When matchmaking started, in Unix milliseconds, while still queued.
  pub queued_since: Option<i64>,
  pub current: Option<LiveMatch>,
  /// Every match id seen this session, newest last, capped at `RECENT_LIMIT`.
  pub recent_match_ids: Vec<String>,
  /// What the bridge reported, dropped when the next lobby is created.
  bridge: Option<BridgeState>,
  /// Taken from the bridge when a started match's lobby closes, and dropped
  /// once the player queues or joins another lobby.
  last_match: Option<FinishedMatch>,
  matchmaking: Matchmaking,
  /// This client started the match about to load: a private lobby it leads or
  /// a bot match. Cleared when the hideout loads.
  own_match_start: bool,
  party: Party,
}

impl LivePhase {
  fn guard(&self) -> MatchmakingGuard {
    if self.party == Party::Member {
      MatchmakingGuard::Member
    } else if self.matchmaking == Matchmaking::Off {
      MatchmakingGuard::Idle
    } else {
      MatchmakingGuard::Active
    }
  }
}

#[cfg(feature = "plugins")]
impl LivePhase {
  pub(crate) fn scoreboard(&self) -> Option<LiveScoreboard> {
    self.bridge.as_ref().map(BridgeState::board)
  }
}

/// A line of `console.log` the live tab cares about.
enum LogEvent<'a> {
  Bridge(BridgeLine),
  /// The match's game state changed, e.g. to `GameInProgress`.
  GameState(&'a str),
  /// Matchmaking started, at this Unix millisecond.
  QueueStarted(i64),
  /// The player cancelled matchmaking, or the GC ended it.
  QueueStopped,
  /// A GC message about parties or lobby invites, sent by the client or not.
  PartyMessage {
    sent: bool,
    name: &'a str,
  },
  /// A local bot match starts; it has no matchmaking.
  BotMatch,
  /// The client loaded a map, e.g. `start` for a match or `dl_hideout`.
  Map(&'a str),
  LobbyCreated {
    lobby_id: &'a str,
    match_id: &'a str,
  },
  LobbyDestroyed {
    lobby_id: &'a str,
  },
}

/// What `line` means, if anything. Most of a log is engine chatter, so each
/// kind is ruled out with a substring check before anything costlier runs.
fn classify(line: &str) -> Option<LogEvent<'_>> {
  static RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
      r"Lobby (\d+) for Match (\d+) (created|destroyed)|k_EMsg(?:ClientToGC(Start|Stop)Matchmaking|GCToClient\w*MatchmakingStopped)\b",
    )
    .expect("invalid regex")
  });
  static PARTY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\[GCClient\] (Send|Recv) msg \d+ \(k_EMsg(\w*(?:Party|LobbyInvite)\w*)\)")
      .expect("invalid regex")
  });

  // Checked first: a bridge line carries player names, which must never read
  // as one of the game's own lines.
  if let Some(bridge) = protocol::parse_line(line) {
    return Some(LogEvent::Bridge(bridge));
  }
  // The hideout's local server logs `ChangeGameState: HeroSelection (3)`; in
  // a match the client logs `OnGameStateChanged: GameInProgress (7)`. Only a
  // lobby's states count, so the hideout's never stand in for a match's.
  if let Some((_, rest)) = line
    .split_once("OnGameStateChanged: ")
    .or_else(|| line.split_once("ChangeGameState: "))
  {
    let (name, _) = rest.split_once(" (")?;
    return Some(LogEvent::GameState(name.trim()));
  }
  if let Some((_, rest)) = line.split_once("[Client] Map: \"") {
    let (name, _) = rest.split_once('"')?;
    return Some(LogEvent::Map(name));
  }
  if line.contains("[GCClient]") && (line.contains("Party") || line.contains("LobbyInvite")) {
    let capture = PARTY.captures(line)?;
    return Some(LogEvent::PartyMessage {
      sent: &capture[1] == "Send",
      name: capture.get(2)?.as_str(),
    });
  }
  if line.contains("Local bot match") {
    return Some(LogEvent::BotMatch);
  }
  if !line.contains("Lobby ") && !line.contains("Matchmaking") {
    return None;
  }
  let capture = RE.captures(line)?;
  // The matchmaking arm has no lobby id; the alternation tells them apart.
  // The GC's own stop message has no Start/Stop word.
  let Some(lobby_id) = capture.get(1) else {
    return Some(
      if capture.get(4).is_some_and(|word| word.as_str() == "Start") {
        let at = protocol::line_time_ms(line).unwrap_or_else(|| Local::now().timestamp_millis());
        LogEvent::QueueStarted(at)
      } else {
        LogEvent::QueueStopped
      },
    );
  };
  let lobby_id = lobby_id.as_str();
  Some(if &capture[3] == "created" {
    LogEvent::LobbyCreated {
      lobby_id,
      match_id: capture.get(2)?.as_str(),
    }
  } else {
    LogEvent::LobbyDestroyed { lobby_id }
  })
}

/// Folds the matchmaking, lobby and live bridge lines of `log` onto an
/// already-known phase.
///
/// A single match writes several hundred kilobytes of engine chatter, so reading
/// a fixed-size tail is not safe - the `created` line of a running match is
/// already ~600 KB from the end by the time it finishes. Callers therefore keep
/// the phase and feed only what was appended since the last call.
///
/// The lines, in the order the game writes them:
/// ```text
/// 13:05:21 [GCClient] Send msg 9010 (k_EMsgClientToGCStartMatchmaking), 263 bytes
/// 13:06:06 Lobby 102014987589037612 for Match 97003070 created
/// 13:38:12 Lobby 102014987589037612 for Match 97003070 destroyed
/// ```
pub fn fold_phase(log: &str, previous: LivePhase) -> LivePhase {
  fold_observing(log, previous, |_, _| {})
}

fn fold_observing(
  log: &str,
  previous: LivePhase,
  mut observe: impl FnMut(&LivePhase, &LivePhase),
) -> LivePhase {
  let mut phase = previous;
  // Line by line, because a lobby line resets the board and has to be seen in
  // order with the bridge lines around it.
  for event in log.lines().filter_map(classify) {
    let before = phase.clone();
    match event {
      LogEvent::Bridge(line) => BridgeState::apply(&mut phase.bridge, line),
      LogEvent::GameState(name) => {
        if let Some(live) = phase.current.as_mut() {
          live.phase = GamePhase::from_state(name);
        }
      }
      LogEvent::QueueStarted(at) => {
        phase.queued_since = Some(at);
        phase.last_match = None;
        phase.matchmaking = Matchmaking::Queued;
        // A private start that led nowhere does not cover the queue's match.
        phase.own_match_start = false;
      }
      LogEvent::QueueStopped => {
        phase.queued_since = None;
        if phase.matchmaking == Matchmaking::Queued {
          phase.matchmaking = Matchmaking::Off;
        }
      }
      LogEvent::PartyMessage { sent, name } => {
        phase.party = phase.party.after_message(sent, name);
        if sent && name == "ClientToGCPartyStartMatch" {
          phase.own_match_start = true;
        }
      }
      LogEvent::BotMatch => phase.own_match_start = true,
      LogEvent::Map(name) => {
        phase.matchmaking = match (phase.matchmaking, name) {
          (Matchmaking::Matched, "dl_hideout") => Matchmaking::Off,
          // A match whose lobby line was missed still holds.
          (_, "start") if !phase.own_match_start => Matchmaking::Matched,
          (unchanged, _) => unchanged,
        };
        if name == "dl_hideout" {
          phase.own_match_start = false;
        }
      }
      LogEvent::LobbyCreated { lobby_id, match_id } => {
        // Holds even after a stop line: the queue may stop as the match is found.
        if !phase.own_match_start {
          phase.matchmaking = Matchmaking::Matched;
        }
        if !phase.recent_match_ids.iter().any(|id| id == match_id) {
          phase.recent_match_ids.push(match_id.to_owned());
          if phase.recent_match_ids.len() > RECENT_LIMIT {
            phase.recent_match_ids.remove(0);
          }
        }
        phase.queued_since = None;
        phase.current = Some(LiveMatch {
          match_id: match_id.to_owned(),
          lobby_id: lobby_id.to_owned(),
          phase: GamePhase::Pregame,
        });
        phase.bridge = None;
        phase.last_match = None;
      }
      // Only clear when the teardown belongs to the lobby we are tracking; an
      // unrelated line must not hide a running match.
      LogEvent::LobbyDestroyed { lobby_id } => {
        if let Some(live) = phase.current.take_if(|live| live.lobby_id == lobby_id) {
          // A lobby left during hero selection never became a match.
          if live.phase != GamePhase::Pregame {
            phase.last_match = phase.bridge.as_ref().map(|bridge| FinishedMatch {
              match_id: live.match_id,
              scoreboard: bridge.board(),
            });
          }
        }
      }
    }
    observe(&before, &phase);
  }
  phase
}

#[derive(Default)]
struct ScanState {
  path: Option<PathBuf>,
  /// When the log we folded was created. The game overwrites it on every start,
  /// so a different value means a new session and everything we know about the
  /// old one - the offset, and a match whose teardown line we will never see
  /// because the game was closed on it - is stale.
  created: Option<std::time::SystemTime>,
  /// How far into the log we have folded, always on a line boundary.
  offset: u64,
  phase: LivePhase,
  /// The game process the fold belongs to. A new one starts over: the party
  /// and match of the last run do not carry into it.
  game_since: Option<SystemTime>,
  /// Whether that process had written the log when it was last read. Until it
  /// does, the log is the previous run's, which the game is about to replace.
  written: bool,
}

impl ScanState {
  fn is_stale(
    &self,
    path: &Path,
    created: Option<SystemTime>,
    len: u64,
    game_since: Option<SystemTime>,
    written: bool,
  ) -> bool {
    self.path.as_deref() != Some(path)
      || self.created != created
      || len < self.offset
      || self.game_since != game_since
      || (written && !self.written)
  }
}

static STATE: LazyLock<Mutex<ScanState>> = LazyLock::new(Mutex::default);

#[cfg(feature = "plugins")]
pub(crate) fn reset_observation(replay: bool) {
  let mut state = STATE.lock().unwrap_or_else(|error| error.into_inner());
  crate::external_plugins::events::game::observe_live(&state.phase, &LivePhase::default(), replay);
  *state = ScanState::default();
}

#[cfg(feature = "plugins")]
pub(crate) fn seed_observation() {
  let state = STATE.lock().unwrap_or_else(|error| error.into_inner());
  crate::external_plugins::events::game::observe_live(&LivePhase::default(), &state.phase, false);
}

/// Reads whatever was appended since the last call and folds it in. The first
/// call walks the whole log, which is what makes starting the app in the middle
/// of a match work; later calls only touch the new bytes.
pub fn status(game_path: &Path) -> LiveMatchStatus {
  let path = console_log_path(game_path);
  if !path.is_file() {
    return LiveMatchStatus::default();
  }

  let since = game_running_since();
  let written = written_by_running_game(&path, since);
  let Some(phase) = phase(&path, since, written) else {
    return LiveMatchStatus {
      console_log_available: true,
      ..LiveMatchStatus::default()
    };
  };
  let matchmaking = if written {
    phase.guard()
  } else {
    MatchmakingGuard::Unknown
  };
  LiveMatchStatus {
    console_log_available: true,
    matchmaking,
    queued_since: phase.queued_since,
    current: phase.current,
    recent_match_ids: phase.recent_match_ids,
    scoreboard: phase.bridge.as_ref().map(BridgeState::board),
    last_match: phase.last_match,
  }
}

fn phase(path: &Path, game_since: Option<SystemTime>, written: bool) -> Option<LivePhase> {
  use std::io::{Read, Seek, SeekFrom};

  let mut state = STATE.lock().ok()?;

  // A different install, or a log that belongs to a different run of the game,
  // starts over. Truncation alone is not enough to notice the latter: a fresh
  // log can already be past where the last one was read by the time we look.
  let metadata = std::fs::metadata(path).ok()?;
  let len = metadata.len();
  let created = metadata.created().ok();
  if state.is_stale(path, created, len, game_since, written) {
    *state = ScanState {
      path: Some(path.to_path_buf()),
      created,
      game_since,
      ..Default::default()
    };
  }
  state.written = written;
  if len == state.offset {
    return Some(state.phase.clone());
  }

  let mut file = std::fs::File::open(path).ok()?;
  file.seek(SeekFrom::Start(state.offset)).ok()?;
  let mut buf = Vec::with_capacity((len - state.offset) as usize);
  file.read_to_end(&mut buf).ok()?;

  // Stop at the last complete line so a half-written one is re-read next time.
  let Some(end) = buf.iter().rposition(|byte| *byte == b'\n') else {
    return Some(state.phase.clone());
  };
  let chunk = String::from_utf8_lossy(&buf[..=end]).into_owned();

  #[cfg(feature = "plugins")]
  let initial = state.offset == 0;
  state.offset += end as u64 + 1;
  let previous = std::mem::take(&mut state.phase);
  #[cfg(feature = "plugins")]
  {
    state.phase = if initial {
      let phase = fold_phase(&chunk, previous);
      crate::external_plugins::events::game::observe_live(&LivePhase::default(), &phase, false);
      phase
    } else {
      fold_observing(&chunk, previous, |before, after| {
        crate::external_plugins::events::game::observe_live(before, after, true)
      })
    };
  }
  #[cfg(not(feature = "plugins"))]
  {
    state.phase = fold_phase(&chunk, previous);
  }
  Some(state.phase.clone())
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::live_bridge::protocol::Team;

  const CREATED: &str = "08/02 12:03:37 Lobby 174072581626958477 for Match 96996563 created";
  const DESTROYED: &str = "08/02 12:35:54 Lobby 174072581626958477 for Match 96996563 destroyed";

  const QUEUED: &str =
    "08/02 13:05:21 [GCClient] Send msg 9010 (k_EMsgClientToGCStartMatchmaking), 263 bytes";

  #[test]
  fn observes_transient_lobbies_even_when_they_close_in_the_same_read() {
    let mut transitions = Vec::new();
    fold_observing(
      &format!("{CREATED}\n{DESTROYED}\n"),
      LivePhase::default(),
      |before, after| {
        transitions.push((
          before.current.as_ref().map(|live| live.match_id.clone()),
          after.current.as_ref().map(|live| live.match_id.clone()),
        ));
      },
    );
    assert_eq!(
      transitions,
      vec![
        (None, Some("96996563".into())),
        (Some("96996563".into()), None)
      ]
    );
  }

  /// Folding a whole log at once, the way the first scan of a session does.
  fn fold_matches_from(log: &str) -> Option<LiveMatch> {
    fold_phase(log, LivePhase::default()).current
  }

  #[test]
  fn finds_the_match_of_the_open_lobby() {
    let live = fold_matches_from(&format!("noise\n{CREATED}\nmore noise\n")).unwrap();

    assert_eq!(live.match_id, "96996563");
    assert_eq!(live.lobby_id, "174072581626958477");
  }

  #[test]
  fn reports_nothing_once_the_lobby_is_torn_down() {
    assert!(fold_matches_from(&format!("{CREATED}\n{DESTROYED}\n")).is_none());
  }

  #[test]
  fn keeps_the_newest_lobby_across_several_matches() {
    let log =
      format!("Lobby 1 for Match 111 created\nLobby 1 for Match 111 destroyed\n{CREATED}\n");

    assert_eq!(fold_matches_from(&log).unwrap().match_id, "96996563");
  }

  #[test]
  fn ignores_a_teardown_for_a_different_lobby() {
    let log = format!("{CREATED}\nLobby 999 for Match 222 destroyed\n");

    assert_eq!(fold_matches_from(&log).unwrap().match_id, "96996563");
  }

  #[test]
  fn handles_a_log_without_any_lobby_lines() {
    assert!(fold_matches_from("just engine noise\n").is_none());
  }

  #[test]
  fn carries_state_across_chunks_so_a_long_match_is_not_lost() {
    // The `created` line scrolls far out of any fixed tail window while the
    // match runs; folding chunk by chunk keeps it.
    let live = fold_phase(CREATED, LivePhase::default());
    let still_live = fold_phase(&"engine noise\n".repeat(50_000), live);

    assert_eq!(still_live.current.as_ref().unwrap().match_id, "96996563");
    assert!(fold_phase(DESTROYED, still_live).current.is_none());
  }

  #[test]
  fn remembers_the_matches_of_this_session() {
    let phase = fold_phase(
      &format!("Lobby 1 for Match 111 created\nLobby 1 for Match 111 destroyed\n{CREATED}\n"),
      LivePhase::default(),
    );

    assert_eq!(phase.recent_match_ids, vec!["111", "96996563"]);
  }

  #[test]
  fn reports_the_matchmaking_queue() {
    let phase = fold_phase(QUEUED, LivePhase::default());

    assert_eq!(phase.queued_since, protocol::line_time_ms(QUEUED));
    assert!(phase.queued_since.is_some());
    assert!(phase.current.is_none());
  }

  #[test]
  fn leaves_the_queue_once_the_lobby_exists() {
    let phase = fold_phase(&format!("{QUEUED}\n{CREATED}\n"), LivePhase::default());

    assert_eq!(phase.queued_since, None);
    assert_eq!(phase.current.unwrap().match_id, "96996563");
  }

  #[test]
  fn clears_the_queue_when_matchmaking_is_cancelled() {
    let queued = fold_phase(QUEUED, LivePhase::default());
    let cancelled = fold_phase(
      "[GCClient] Send msg 9012 (k_EMsgClientToGCStopMatchmaking), 8 bytes",
      queued,
    );

    assert_eq!(cancelled.queued_since, None);
  }

  fn matchmaking_after(log: &str) -> Matchmaking {
    fold_phase(log, LivePhase::default()).matchmaking
  }

  const STOPPED_BY_GC: &str =
    "12/01 10:20:00 [GCClient] Recv msg 9097 (k_EMsgGCToClientMatchmakingStopped), 6 bytes";
  const MATCH_MAP: &str = "12/01 10:13:03 [Client] Map: \"start\"";
  const HIDEOUT_MAP: &str = "12/01 10:14:01 [Client] Map: \"dl_hideout\"";

  #[test]
  fn only_a_log_written_since_the_game_started_can_tell() {
    let started = SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1_000);
    let before = started - std::time::Duration::from_secs(1);
    let after = started + std::time::Duration::from_secs(1);

    assert!(written_since(Some(started), Some(after)));
    // Left from an earlier run: the game does not write it this time.
    assert!(!written_since(Some(started), Some(before)));
    assert!(!written_since(None, Some(after)));
    assert!(!written_since(Some(started), None));
  }

  #[test]
  fn starting_matchmaking_holds_the_guard() {
    assert_eq!(matchmaking_after(QUEUED), Matchmaking::Queued);
  }

  #[test]
  fn cancelling_or_the_gc_stopping_the_queue_releases_the_guard() {
    let cancel = "[GCClient] Send msg 9012 (k_EMsgClientToGCStopMatchmaking), 8 bytes";
    assert_eq!(
      matchmaking_after(&format!("{QUEUED}\n{cancel}\n")),
      Matchmaking::Off
    );
    assert_eq!(
      matchmaking_after(&format!("{QUEUED}\n{STOPPED_BY_GC}\n")),
      Matchmaking::Off
    );
    // The receive line's exact shape is unseen; the bare name is enough.
    assert_eq!(
      matchmaking_after(&format!("{QUEUED}\nk_EMsgGCToClientMatchmakingStopped\n")),
      Matchmaking::Off
    );
  }

  #[test]
  fn a_found_match_holds_the_guard_until_the_hideout_loads_after_it() {
    let in_match = matchmaking_after(&format!("{QUEUED}\n{HIDEOUT_MAP}\n{MATCH_MAP}\n"));
    assert_eq!(in_match, Matchmaking::Matched);
    // A stop line as the match is found must not release it.
    let stopped = fold_phase(
      &format!("{QUEUED}\n{CREATED}\n{STOPPED_BY_GC}\n{MATCH_MAP}\n"),
      LivePhase::default(),
    );
    assert_eq!(stopped.matchmaking, Matchmaking::Matched);

    assert_eq!(
      fold_phase(HIDEOUT_MAP, stopped).matchmaking,
      Matchmaking::Off
    );
  }

  /// A private lobby this client leads, in the order a real log wrote it.
  const PRIVATE_MATCH: &str =
    "12/01 16:03:51 Local bot match: Init. -citadel_local_lobby='', -citadel_local_report_port=0
12/01 16:03:59 [Client] Map: \"dl_hideout\"
12/01 16:08:53 [GCClient] Send msg 9123 (k_EMsgClientToGCPartyCreate), 269 bytes
12/01 16:08:54 [GCClient] Recv msg 9124 (k_EMsgClientToGCPartyCreateResponse), 28 bytes
12/01 16:08:55 [GCClient] Send msg 9129 (k_EMsgClientToGCPartyAction), 30 bytes
12/01 16:09:07 [GCClient] Send msg 9142 (k_EMsgClientToGCPartySetReadyState), 36 bytes
12/01 16:09:09 [GCClient] Send msg 9131 (k_EMsgClientToGCPartyStartMatch), 26 bytes
12/01 16:09:09 [GCClient] Recv msg 9132 (k_EMsgClientToGCPartyStartMatchResponse), 21 bytes
12/01 16:09:10 Lobby 7 for Match 70 created
12/01 16:09:11 [Client] Map: \"start\"
";
  const BACK_IN_HIDEOUT: &str = "12/01 16:12:57 [Client] Map: \"<empty>\"
12/01 16:12:57 Lobby 7 for Match 70 destroyed
12/01 16:12:57 [GCClient] Send msg 10023 (k_EMsgServerToGCEnterMatchmaking), 43 bytes
12/01 16:12:58 [Client] Map: \"dl_hideout\"
";
  const LEAVE: &str =
    "12/01 16:13:01 [GCClient] Send msg 9125 (k_EMsgClientToGCPartyLeave), 26 bytes";
  const JOIN: &str =
    "12/01 16:13:05 [GCClient] Send msg 9127 (k_EMsgClientToGCPartyJoinViaCode), 30 bytes";
  const CANCEL: &str = "[GCClient] Send msg 9012 (k_EMsgClientToGCStopMatchmaking), 8 bytes";

  fn guard_after(log: &str) -> MatchmakingGuard {
    fold_phase(log, LivePhase::default()).guard()
  }

  #[test]
  fn a_private_lobby_the_player_starts_never_holds_the_guard() {
    let in_match = fold_phase(PRIVATE_MATCH, LivePhase::default());
    assert_eq!(in_match.guard(), MatchmakingGuard::Idle);
    assert_eq!(
      fold_phase(BACK_IN_HIDEOUT, in_match).guard(),
      MatchmakingGuard::Idle
    );
  }

  #[test]
  fn a_lobby_the_player_did_not_start_holds_the_guard() {
    // The bot line at boot comes before the first hideout and starts nothing.
    let boot =
      "12/01 16:03:51 Local bot match: Init.\n12/01 16:03:59 [Client] Map: \"dl_hideout\"\n";
    assert_eq!(
      guard_after(&format!("{boot}{CREATED}\n")),
      MatchmakingGuard::Active
    );
    // A start from before the last hideout does not cover the next lobby.
    assert_eq!(
      guard_after(&format!("{PRIVATE_MATCH}{BACK_IN_HIDEOUT}{CREATED}\n")),
      MatchmakingGuard::Active
    );
    // A missed lobby line: the match's map still holds it.
    assert_eq!(
      guard_after(&format!("{HIDEOUT_MAP}\n{MATCH_MAP}\n")),
      MatchmakingGuard::Active
    );
  }

  #[test]
  fn a_queue_after_a_private_start_that_led_nowhere_still_holds() {
    let start = "[GCClient] Send msg 9131 (k_EMsgClientToGCPartyStartMatch), 26 bytes";
    let log = format!(
      "{HIDEOUT_MAP}
{start}
{QUEUED}
{CREATED}
{CANCEL}
{MATCH_MAP}
"
    );
    assert_eq!(guard_after(&log), MatchmakingGuard::Active);
  }

  #[test]
  fn a_bot_match_never_holds_the_guard() {
    let log =
      format!("{HIDEOUT_MAP}\n12/01 10:20:00 Local bot match: Init.\n{CREATED}\n{MATCH_MAP}\n");
    assert_eq!(guard_after(&log), MatchmakingGuard::Idle);
  }

  #[test]
  fn a_stop_before_the_lobby_line_does_not_release_the_match() {
    for stop in [CANCEL, STOPPED_BY_GC] {
      let found = fold_phase(&format!("{QUEUED}\n{stop}\n"), LivePhase::default());
      // Queued only: the stop may release.
      assert_eq!(found.guard(), MatchmakingGuard::Idle, "{stop}");
      let lobby = fold_phase(CREATED, found);
      assert_eq!(lobby.guard(), MatchmakingGuard::Active, "{stop}");
      // Only the hideout releases it.
      let stopped_again = fold_phase(stop, lobby);
      assert_eq!(stopped_again.guard(), MatchmakingGuard::Active, "{stop}");
      assert_eq!(
        fold_phase(HIDEOUT_MAP, stopped_again).guard(),
        MatchmakingGuard::Idle
      );
    }
  }

  #[test]
  fn a_party_member_holds_the_guard_until_leaving() {
    let member = fold_phase(&format!("{HIDEOUT_MAP}\n{JOIN}\n"), LivePhase::default());
    assert_eq!(member.guard(), MatchmakingGuard::Member);
    // The leader's match reaches the member as a lobby line and a map load.
    let in_match = fold_phase(&format!("{CREATED}\n{MATCH_MAP}\n{HIDEOUT_MAP}\n"), member);
    assert_eq!(in_match.guard(), MatchmakingGuard::Member);
    assert_eq!(fold_phase(LEAVE, in_match).guard(), MatchmakingGuard::Idle);
  }

  #[test]
  fn a_party_whose_leader_is_unknown_holds_the_guard() {
    let ready = "[GCClient] Send msg 9142 (k_EMsgClientToGCPartySetReadyState), 36 bytes";
    assert_eq!(guard_after(ready), MatchmakingGuard::Member);
    // The leader's own party messages keep it the leader.
    let create = "[GCClient] Send msg 9123 (k_EMsgClientToGCPartyCreate), 269 bytes";
    assert_eq!(
      guard_after(&format!("{create}\n{ready}\n")),
      MatchmakingGuard::Idle
    );
    // A reply is not something the player did.
    let reply = "[GCClient] Recv msg 9128 (k_EMsgClientToGCPartyJoinResponse), 19 bytes";
    assert_eq!(guard_after(reply), MatchmakingGuard::Idle);
  }

  fn gc(direction: &str, name: &str) -> String {
    format!("12/01 16:20:00 [GCClient] {direction} msg 9000 (k_EMsg{name}), 20 bytes\n")
  }

  fn party_after(log: &str) -> Party {
    fold_phase(log, LivePhase::default()).party
  }

  #[test]
  fn joining_or_accepting_an_invite_makes_a_member() {
    for name in [
      "ClientToGCPartyJoin",
      "ClientToGCPartyJoinViaCode",
      "GCPartyInviteResponse",
      "GCLobbyInviteResponse",
      "ClientToGCPartyJoinSomethingNew",
    ] {
      assert_eq!(party_after(&gc("Send", name)), Party::Member, "{name}");
    }
    // A leader who joins another party follows its leader.
    let create = gc("Send", "ClientToGCPartyCreate");
    assert_eq!(
      party_after(&format!("{create}{}", gc("Send", "ClientToGCPartyJoin"))),
      Party::Member
    );
  }

  #[test]
  fn a_party_event_makes_a_member_unless_the_player_leads() {
    let event = gc("Recv", "GCToClientPartyEvent");
    assert_eq!(party_after(&event), Party::Member);
    for lead in ["ClientToGCPartyCreate", "ClientToGCPartyStartMatch"] {
      assert_eq!(
        party_after(&format!("{}{event}", gc("Send", lead))),
        Party::Leader,
        "{lead}"
      );
    }
  }

  #[test]
  fn inviting_someone_marks_the_leader() {
    assert_eq!(
      party_after(&gc("Send", "ClientToGCPartyInviteUser")),
      Party::Leader
    );
  }

  #[test]
  fn leaving_or_being_kicked_makes_the_player_solo_again() {
    let join = gc("Send", "ClientToGCPartyJoin");
    for name in ["ClientToGCPartyLeave", "GCLeaveParty", "GCKickFromParty"] {
      for direction in ["Send", "Recv"] {
        assert_eq!(
          party_after(&format!("{join}{}", gc(direction, name))),
          Party::Solo,
          "{direction} {name}"
        );
      }
    }
  }

  #[test]
  fn invitations_alone_and_guild_messages_change_nothing() {
    for (direction, name) in [
      ("Recv", "GCInviteToParty"),
      ("Recv", "GCInviteToLobby"),
      ("Send", "ClientToGCCabalPartyJoin"),
      ("Send", "GCCabalInviteResponse"),
      ("Recv", "GCToClientCabalPartyEvent"),
    ] {
      assert_eq!(
        party_after(&gc(direction, name)),
        Party::Solo,
        "{direction} {name}"
      );
    }
  }

  #[test]
  fn a_new_game_process_starts_the_log_over() {
    let path = Path::new("console.log");
    let at = |secs| Some(SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(secs));
    let state = ScanState {
      path: Some(path.to_path_buf()),
      created: at(1),
      offset: 100,
      phase: fold_phase(JOIN, LivePhase::default()),
      game_since: at(10),
      written: true,
    };
    assert!(!state.is_stale(path, at(1), 200, at(10), true));
    // Another process, even with the same file and a longer log.
    assert!(state.is_stale(path, at(1), 200, at(20), true));
    assert!(state.is_stale(path, at(1), 200, None, false));
    // The running game writes over the previous run's log.
    let previous_run = ScanState {
      written: false,
      ..state
    };
    assert!(!previous_run.is_stale(path, at(1), 200, at(10), false));
    assert!(previous_run.is_stale(path, at(1), 200, at(10), true));
  }

  #[test]
  fn lines_that_only_look_like_matchmaking_are_ignored() {
    let garbage = "[GCClient] Send msg (k_EMsgClientToGCStartMatchmakingX)
k_EMsgServerToGCMatchmakingStopped
[Client] Map: \"start
Map: \"start\"
";
    assert_eq!(matchmaking_after(garbage), Matchmaking::Off);
    let queued = fold_phase(QUEUED, LivePhase::default());
    assert_eq!(fold_phase(garbage, queued).matchmaking, Matchmaking::Queued);
  }

  const FRIENDLY: &str = r#"10/28 00:41:07 [PanoramaScript] [DMM-LIVE] {"v":2,"side":"friendly","clock":"12:34","players":[{"n":"Okaza","hid":13,"hn":"Haze","s":"12.3k","l":14,"k":5,"d":1,"a":7,"o":4210,"me":true,"dead":false}]}"#;
  const ENEMY: &str = r#"10/28 00:41:09 [PanoramaScript] [DMM-LIVE] {"v":2,"side":"enemy","clock":"12:36","players":[{"n":"Rival","hid":6,"hn":"Abrams","s":"9,870","l":12,"k":2,"d":3,"a":4,"o":null,"me":false,"dead":true}]}"#;

  fn board(phase: &LivePhase) -> LiveScoreboard {
    phase.bridge.as_ref().expect("a board").board()
  }

  #[test]
  fn reads_both_teams_from_the_bridge() {
    let board = board(&fold_phase(
      &format!("{CREATED}\n{FRIENDLY}\n{ENEMY}\n"),
      LivePhase::default(),
    ));

    assert_eq!(board.clock_seconds, Some(12 * 60 + 36));
    assert!(board.reported_at.is_some());
    let me = &board.friendly[0];
    assert_eq!(me.name, "Okaza");
    assert_eq!(me.hero_id, Some(13));
    assert_eq!(me.souls, Some(12_300));
    assert_eq!(me.objective_damage, Some(4210));
    assert!(me.is_local);
    let rival = &board.enemy[0];
    assert_eq!(rival.souls, Some(9_870));
    assert_eq!(rival.objective_damage, None);
    assert!(rival.is_dead);
  }

  #[test]
  fn gives_players_the_accounts_the_versus_screen_listed() {
    let roster = r#"10/28 04:30:01 [PanoramaScript] [DMM-LIVE-ROSTER] {"v":2,"teams":[{"players":[{"n":"Okaza","id":"76561198276744320"},{"n":"Bot0","id":null}]},{"players":[{"n":"Rival","id":"1234"}]}]}"#;
    // The roster comes before the top bar exists, and must still apply to it.
    let board = board(&fold_phase(
      &format!("{roster}\n{FRIENDLY}\n{ENEMY}\n"),
      LivePhase::default(),
    ));

    assert_eq!(board.friendly[0].account_id, Some(316_478_592));
    assert_eq!(board.enemy[0].account_id, Some(1234));
  }

  #[test]
  fn follows_the_game_state_of_the_match_not_the_hideout() {
    // The hideout runs straight through every state to GameInProgress.
    let hideout =
      "04:25:53 ChangeGameState: HeroSelection (3)\n04:25:53 ChangeGameState: GameInProgress (7)\n";
    let in_hideout = fold_phase(hideout, LivePhase::default());
    assert!(in_hideout.current.is_none());

    // Captured from a real match: the client logs OnGameStateChanged.
    let joined = fold_phase(&format!("{CREATED}\n"), in_hideout);
    assert_eq!(joined.current.as_ref().unwrap().phase, GamePhase::Pregame);
    let intro = fold_phase(
      "10/28 04:34:07 OnGameStateChanged: MatchIntro (4)\n",
      joined,
    );
    assert_eq!(intro.current.as_ref().unwrap().phase, GamePhase::Pregame);

    let started = fold_phase(
      "10/28 04:34:43 OnGameStateChanged: GameInProgress (7)\n",
      intro,
    );
    assert_eq!(
      started.current.as_ref().unwrap().phase,
      GamePhase::InProgress
    );
  }

  #[test]
  fn the_local_players_team_is_friendly_whichever_slot_it_is_in() {
    // Captured from a real match: the local player sat in the `TeamEnemy` slot.
    let enemy_slot = r#"10/28 03:31:52 [PanoramaScript] [DMM-LIVE] {"v":2,"side":"enemy","clock":null,"players":[{"n":"Snôòpy","hid":null,"hn":"Wraith","s":"2.0<span class=\"demote\">k</span>","l":4,"k":0,"d":0,"a":0,"o":9,"me":true,"dead":false}]}"#;
    let friendly_slot = r#"10/28 03:31:52 [PanoramaScript] [DMM-LIVE] {"v":2,"side":"friendly","clock":null,"players":[{"n":"Paige","hid":null,"hn":"Paige","s":"1.2<span class=\"demote\">k</span>","l":2,"k":0,"d":0,"a":0,"o":0,"me":false,"dead":false}]}"#;

    let phase = fold_phase(
      &format!("{friendly_slot}\n{enemy_slot}\n"),
      LivePhase::default(),
    );
    let first = board(&phase);

    assert_eq!(first.friendly[0].name, "Snôòpy");
    assert_eq!(first.friendly[0].souls, Some(2_000));
    assert_eq!(first.enemy[0].name, "Paige");
    // Statlocker showed this player on the Archmother.
    assert_eq!(first.team, Team::Archmother);

    // A later report for the other slot must not move the teams around.
    let later = board(&fold_phase(friendly_slot, phase));
    assert_eq!(later.friendly[0].name, "Snôòpy");
    assert_eq!(later.enemy[0].name, "Paige");
  }

  #[test]
  fn a_new_lobby_starts_an_empty_board() {
    let played = fold_phase(
      &format!("{CREATED}\n{FRIENDLY}\n{DESTROYED}\n"),
      LivePhase::default(),
    );
    // The finished match stays readable until the next one forms.
    assert!(played.bridge.is_some());

    let next = fold_phase("Lobby 2 for Match 333 created\n", played);
    assert!(next.bridge.is_none());
  }

  #[test]
  fn keeps_the_last_match_past_the_hideout_until_the_next_queue() {
    let started = "10/28 04:34:43 OnGameStateChanged: GameInProgress (7)";
    let hideout = r#"10/28 00:50:00 [PanoramaScript] [DMM-LIVE] {"v":2,"side":"friendly","clock":"0:05","players":[{"n":"Okaza","hid":1,"hn":"Infernus","s":"0","l":1,"k":0,"d":0,"a":0,"o":0,"me":true,"dead":false}]}"#;
    let back_home = fold_phase(
      &format!("{CREATED}\n{started}\n{FRIENDLY}\n{DESTROYED}\n{hideout}\n"),
      LivePhase::default(),
    );

    let last = back_home.last_match.as_ref().expect("the last match");
    assert_eq!(last.match_id, "96996563");
    assert_eq!(
      last.scoreboard.friendly[0].hero_name.as_deref(),
      Some("Haze")
    );

    assert!(fold_phase(QUEUED, back_home).last_match.is_none());
  }

  #[test]
  fn a_lobby_left_before_the_match_started_is_not_kept() {
    let dodged = fold_phase(
      &format!("{CREATED}\n{FRIENDLY}\n{DESTROYED}\n"),
      LivePhase::default(),
    );

    assert!(dodged.last_match.is_none());
  }

  #[test]
  fn a_report_for_an_unknown_side_starts_no_board() {
    let phase = fold_phase(
      "[DMM-LIVE] {\"v\":2,\"side\":\"TeamRenamed\",\"players\":[]}\n",
      LivePhase::default(),
    );

    assert!(phase.bridge.is_none());
  }

  #[test]
  fn skips_bridge_lines_it_cannot_read() {
    let phase = fold_phase(
      &format!(
        "{FRIENDLY}\n[DMM-LIVE] not json\n[DMM-LIVE] {{\"v\":1,\"side\":\"friendly\",\"players\":[]}}\n"
      ),
      LivePhase::default(),
    );

    assert_eq!(board(&phase).friendly.len(), 1);
  }
}
