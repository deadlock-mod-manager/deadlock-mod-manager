//! Whether the player is in matchmaking or a match it found, from the GC lines
//! of the console log: the queue, party and lobby messages and the maps loaded.

use serde::Serialize;
use ts_rs::TS;

/// Whether the player may be in matchmaking or in a match this client did not
/// start.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum MatchmakingState {
  Idle,
  /// Queued, ready in a party, or in a match this client did not start, until
  /// back in the hideout.
  Active,
  /// The log cannot tell: missing, unreadable, or left from an earlier run
  /// because the running game does not write it.
  #[default]
  Unknown,
}

/// How far matchmaking got.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
enum Stage {
  #[default]
  Off,
  Queued,
  /// A lobby this client did not start exists. Only the hideout loading after
  /// it ends this: the queue's stop lines may come as the match is found.
  Matched,
}

/// Folds the log's matchmaking events into a [`MatchmakingState`].
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(super) struct MatchmakingTracker {
  stage: Stage,
  /// This client started the match about to load: a private lobby it leads or
  /// a bot match. Cleared when the hideout loads.
  own_match_start: bool,
  /// When the player readied in a party, in Unix milliseconds. A party queues
  /// once everyone is ready, and neither its queue nor a found match writes a
  /// line before the lobby's, seconds before the match's map loads.
  ready_at: Option<i64>,
}

/// How long Ready waits for this client's own start before it holds. A leader
/// readies then starts a custom game within two seconds in every log seen,
/// while a party's queue took at least 16 seconds to find its lobby.
const READY_GRACE_MS: i64 = 8_000;

impl MatchmakingTracker {
  /// The state at `now_ms`, after [`Self::latch_ready`] at the same clock.
  pub(super) fn state(&self, now_ms: i64) -> MatchmakingState {
    let ready = self
      .ready_at
      .is_some_and(|at| now_ms.saturating_sub(at) >= READY_GRACE_MS);
    if ready || self.stage != Stage::Off {
      MatchmakingState::Active
    } else {
      MatchmakingState::Idle
    }
  }

  /// Keeps holding a Ready whose grace is over, or that is stamped ahead of
  /// `now_ms`, so a clock change cannot open a grace again.
  pub(super) fn latch_ready(&mut self, now_ms: i64) {
    if self
      .ready_at
      .is_some_and(|at| !(0..READY_GRACE_MS).contains(&now_ms.saturating_sub(at)))
    {
      self.ready_at = Some(i64::MIN);
    }
  }

  pub(super) fn queue_started(&mut self) {
    self.stage = Stage::Queued;
    // A private start that led nowhere does not cover the queue's match.
    self.own_match_start = false;
  }

  pub(super) fn queue_stopped(&mut self) {
    if self.stage == Stage::Queued {
      self.stage = Stage::Off;
    }
  }

  /// The party GC message `name`, without `k_EMsg`.
  pub(super) fn party_message(&mut self, sent: bool, name: &str, at: Option<i64>) {
    match (sent, name) {
      // A private start that led nowhere does not cover the next party's match.
      (_, "ClientToGCPartyLeave" | "GCLeaveParty" | "GCKickFromParty") => {
        self.ready_at = None;
        self.own_match_start = false;
      }
      // The line does not say ready or not, and a mode change can reset Ready
      // before the player sends it again, so any send holds until the match
      // is over: taking Ready back is not seen. A stamp that does not parse
      // holds at once.
      (true, "ClientToGCPartySetReadyState") => {
        self.ready_at.get_or_insert(at.unwrap_or(i64::MIN));
      }
      (true, "ClientToGCPartyStartMatch") => {
        self.own_match_start = true;
        self.ready_at = None;
      }
      _ => {}
    }
  }

  pub(super) fn bot_match(&mut self) {
    self.own_match_start = true;
  }

  pub(super) fn map_loaded(&mut self, name: &str) {
    self.stage = match (self.stage, name) {
      (Stage::Matched, "dl_hideout") => {
        // A party is not ready again after its match.
        self.ready_at = None;
        Stage::Off
      }
      // A match whose lobby line was missed still holds.
      (_, "start") if !self.own_match_start => Stage::Matched,
      (unchanged, _) => unchanged,
    };
    if name == "dl_hideout" {
      self.own_match_start = false;
    }
  }

  /// Holds even after a stop line: the queue may stop as the match is found.
  pub(super) fn lobby_created(&mut self) {
    if !self.own_match_start {
      self.stage = Stage::Matched;
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::live_bridge::protocol::line_time_ms;
  use crate::live_match::{LivePhase, fold_phase};

  const LATER: i64 = i64::MAX;

  const CREATED: &str = "08/02 12:03:37 Lobby 174072581626958477 for Match 96996563 created";
  const QUEUED: &str =
    "08/02 13:05:21 [GCClient] Send msg 9010 (k_EMsgClientToGCStartMatchmaking), 263 bytes";

  fn matchmaking_after(log: &str) -> Stage {
    fold_phase(log, LivePhase::default()).matchmaking.stage
  }

  const STOPPED_BY_GC: &str =
    "12/01 10:20:00 [GCClient] Recv msg 9097 (k_EMsgGCToClientMatchmakingStopped), 6 bytes";
  const MATCH_MAP: &str = "12/01 10:13:03 [Client] Map: \"start\"";
  const HIDEOUT_MAP: &str = "12/01 10:14:01 [Client] Map: \"dl_hideout\"";

  #[test]
  fn starting_matchmaking_holds_the_guard() {
    assert_eq!(matchmaking_after(QUEUED), Stage::Queued);
  }

  #[test]
  fn cancelling_or_the_gc_stopping_the_queue_releases_the_guard() {
    let cancel = "[GCClient] Send msg 9012 (k_EMsgClientToGCStopMatchmaking), 8 bytes";
    assert_eq!(
      matchmaking_after(&format!("{QUEUED}\n{cancel}\n")),
      Stage::Off
    );
    assert_eq!(
      matchmaking_after(&format!("{QUEUED}\n{STOPPED_BY_GC}\n")),
      Stage::Off
    );
    // The receive line's exact shape is unseen; the bare name is enough.
    assert_eq!(
      matchmaking_after(&format!("{QUEUED}\nk_EMsgGCToClientMatchmakingStopped\n")),
      Stage::Off
    );
  }

  #[test]
  fn a_found_match_holds_the_guard_until_the_hideout_loads_after_it() {
    let in_match = matchmaking_after(&format!("{QUEUED}\n{HIDEOUT_MAP}\n{MATCH_MAP}\n"));
    assert_eq!(in_match, Stage::Matched);
    // A stop line as the match is found must not release it.
    let stopped = fold_phase(
      &format!("{QUEUED}\n{CREATED}\n{STOPPED_BY_GC}\n{MATCH_MAP}\n"),
      LivePhase::default(),
    );
    assert_eq!(stopped.matchmaking.stage, Stage::Matched);

    assert_eq!(
      fold_phase(HIDEOUT_MAP, stopped).matchmaking.stage,
      Stage::Off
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
  const JOIN: &str =
    "12/01 16:13:05 [GCClient] Send msg 9127 (k_EMsgClientToGCPartyJoinViaCode), 30 bytes";
  const CANCEL: &str = "[GCClient] Send msg 9012 (k_EMsgClientToGCStopMatchmaking), 8 bytes";

  fn guard_after(log: &str) -> MatchmakingState {
    fold_phase(log, LivePhase::default())
      .matchmaking
      .state(LATER)
  }

  #[test]
  fn a_private_lobby_the_player_starts_never_holds_the_guard() {
    let in_match = fold_phase(PRIVATE_MATCH, LivePhase::default());
    assert_eq!(in_match.matchmaking.state(LATER), MatchmakingState::Idle);
    assert_eq!(
      fold_phase(BACK_IN_HIDEOUT, in_match)
        .matchmaking
        .state(LATER),
      MatchmakingState::Idle
    );
  }

  #[test]
  fn a_lobby_the_player_did_not_start_holds_the_guard() {
    // The bot line at boot comes before the first hideout and starts nothing.
    let boot =
      "12/01 16:03:51 Local bot match: Init.\n12/01 16:03:59 [Client] Map: \"dl_hideout\"\n";
    assert_eq!(
      guard_after(&format!("{boot}{CREATED}\n")),
      MatchmakingState::Active
    );
    // A start from before the last hideout does not cover the next lobby.
    assert_eq!(
      guard_after(&format!("{PRIVATE_MATCH}{BACK_IN_HIDEOUT}{CREATED}\n")),
      MatchmakingState::Active
    );
    // A missed lobby line: the match's map still holds it.
    assert_eq!(
      guard_after(&format!("{HIDEOUT_MAP}\n{MATCH_MAP}\n")),
      MatchmakingState::Active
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
    assert_eq!(guard_after(&log), MatchmakingState::Active);
  }

  #[test]
  fn a_bot_match_never_holds_the_guard() {
    let log =
      format!("{HIDEOUT_MAP}\n12/01 10:20:00 Local bot match: Init.\n{CREATED}\n{MATCH_MAP}\n");
    assert_eq!(guard_after(&log), MatchmakingState::Idle);
  }

  #[test]
  fn a_stop_before_the_lobby_line_does_not_release_the_match() {
    for stop in [CANCEL, STOPPED_BY_GC] {
      let found = fold_phase(&format!("{QUEUED}\n{stop}\n"), LivePhase::default());
      // Queued only: the stop may release.
      assert_eq!(
        found.matchmaking.state(LATER),
        MatchmakingState::Idle,
        "{stop}"
      );
      let lobby = fold_phase(CREATED, found);
      assert_eq!(
        lobby.matchmaking.state(LATER),
        MatchmakingState::Active,
        "{stop}"
      );
      // Only the hideout releases it.
      let stopped_again = fold_phase(stop, lobby);
      assert_eq!(
        stopped_again.matchmaking.state(LATER),
        MatchmakingState::Active,
        "{stop}"
      );
      assert_eq!(
        fold_phase(HIDEOUT_MAP, stopped_again)
          .matchmaking
          .state(LATER),
        MatchmakingState::Idle
      );
    }
  }

  const READY: &str =
    "12/08 21:07:29 [GCClient] Send msg 9142 (k_EMsgClientToGCPartySetReadyState), 56 bytes";

  /// A member's match, in the order a real log wrote it: the leader's queue
  /// and the match found leave no line before the lobby's.
  const MEMBER_MATCH: &str =
    "12/08 21:06:26 [GCClient] Send msg 9127 (k_EMsgClientToGCPartyJoin), 30 bytes
12/08 21:06:26 [GCClient] Recv msg 9135 (k_EMsgGCToClientPartyEvent), 60 bytes
12/08 21:06:27 [Client] Map: \"dl_hideout\"
12/08 21:07:29 [GCClient] Send msg 9142 (k_EMsgClientToGCPartySetReadyState), 56 bytes
12/08 21:07:30 [GCClient] Send msg 9207 (k_EMsgClientToGCPartySetMode), 20 bytes
12/08 21:08:10 Lobby 102196582885219514 for Match 150970331 created
12/08 21:08:13 [Client] Map: \"start\"
";

  /// A mode change reset Ready and the player readied again before the
  /// queue, in the order a real log wrote it.
  const READY_TWICE: &str =
    "12/07 16:28:36 [GCClient] Send msg 9207 (k_EMsgClientToGCPartySetMode), 34 bytes
12/07 16:28:37 [GCClient] Send msg 9142 (k_EMsgClientToGCPartySetReadyState), 56 bytes
12/07 16:28:44 [GCClient] Send msg 9207 (k_EMsgClientToGCPartySetMode), 34 bytes
12/07 16:28:44 CMsgGCToClientPartyEvent: { party_id: 1 event: k_eDraftEnded_User initiator_account_id: 2 }
12/07 16:28:50 [GCClient] Send msg 9207 (k_EMsgClientToGCPartySetMode), 34 bytes
12/07 16:28:51 [GCClient] Send msg 9142 (k_EMsgClientToGCPartySetReadyState), 56 bytes
";

  #[test]
  fn ready_holds_only_once_its_grace_passes_without_a_start() {
    let ready = fold_phase(READY, LivePhase::default()).matchmaking;
    let at = line_time_ms(READY).expect("stamped line");
    assert_eq!(ready.state(at + READY_GRACE_MS - 1), MatchmakingState::Idle);
    assert_eq!(ready.state(at + READY_GRACE_MS), MatchmakingState::Active);
  }

  #[test]
  fn ready_without_a_stamp_holds_at_once() {
    let unstamped = "[GCClient] Send msg 9142 (k_EMsgClientToGCPartySetReadyState), 36 bytes";
    let ready = fold_phase(unstamped, LivePhase::default()).matchmaking;
    assert_eq!(ready.state(0), MatchmakingState::Active);
  }

  #[test]
  fn a_latched_ready_keeps_holding_across_a_clock_change() {
    let at = line_time_ms(READY).expect("stamped line");
    let mut ahead = fold_phase(READY, LivePhase::default()).matchmaking;
    ahead.latch_ready(at - 1_000);
    for now in [at, at + 2_000, at + READY_GRACE_MS] {
      assert_eq!(ahead.state(now), MatchmakingState::Active, "{now}");
    }
    let mut expired = fold_phase(READY, LivePhase::default()).matchmaking;
    expired.latch_ready(at + READY_GRACE_MS + 1_000);
    assert_eq!(expired.state(at + 2_000), MatchmakingState::Active);
    // A stamp still in its grace keeps it.
    let mut behind = fold_phase(READY, LivePhase::default()).matchmaking;
    behind.latch_ready(at + 1_000);
    assert_eq!(behind.state(at + 2_000), MatchmakingState::Idle);
  }

  #[test]
  fn readying_again_after_a_reset_still_holds_the_guard() {
    // Within the second send's grace, but long past the first's.
    let ready_twice = fold_phase(READY_TWICE, LivePhase::default());
    let now = line_time_ms("12/07 16:28:52 x").expect("stamp");
    assert_eq!(ready_twice.matchmaking.state(now), MatchmakingState::Active);
  }

  #[test]
  fn ready_holds_the_guard_through_the_match_until_the_hideout_after_it() {
    let in_match = fold_phase(MEMBER_MATCH, LivePhase::default());
    assert_eq!(in_match.matchmaking.state(LATER), MatchmakingState::Active);
    let back = fold_phase(HIDEOUT_MAP, in_match);
    assert_eq!(back.matchmaking.state(LATER), MatchmakingState::Idle);
    // The party is not ready after its match, so the next send readies again.
    assert_eq!(
      fold_phase(READY, back).matchmaking.state(LATER),
      MatchmakingState::Active
    );
  }

  #[test]
  fn a_hideout_reload_while_ready_keeps_the_guard() {
    let ready = fold_phase(&format!("{JOIN}\n{READY}\n"), LivePhase::default());
    assert_eq!(
      fold_phase(HIDEOUT_MAP, ready).matchmaking.state(LATER),
      MatchmakingState::Active
    );
  }

  fn gc(direction: &str, name: &str) -> String {
    format!("12/01 16:20:00 [GCClient] {direction} msg 9000 (k_EMsg{name}), 20 bytes\n")
  }

  #[test]
  fn leaving_or_being_kicked_is_not_ready_any_more() {
    for name in ["ClientToGCPartyLeave", "GCLeaveParty", "GCKickFromParty"] {
      for direction in ["Send", "Recv"] {
        assert_eq!(
          guard_after(&format!("{READY}\n{}", gc(direction, name))),
          MatchmakingState::Idle,
          "{direction} {name}"
        );
      }
    }
  }

  #[test]
  fn a_private_start_before_leaving_still_releases_the_next_party_match() {
    let start = gc("Send", "ClientToGCPartyStartMatch");
    let leave = gc("Send", "ClientToGCPartyLeave");
    assert_eq!(
      guard_after(&format!(
        "{start}{leave}{READY}\n{CREATED}\n{HIDEOUT_MAP}\n"
      )),
      MatchmakingState::Idle
    );
  }

  #[test]
  fn other_party_messages_and_replies_change_nothing() {
    for (direction, name) in [
      ("Recv", "ClientToGCPartySetReadyStateResponse"),
      ("Recv", "GCToClientPartyEvent"),
      ("Send", "ClientToGCPartyJoin"),
      ("Send", "ClientToGCPartyInviteUser"),
      ("Send", "ClientToGCPartySetMode"),
      ("Send", "ClientToGCCabalPartyJoin"),
    ] {
      assert_eq!(
        guard_after(&gc(direction, name)),
        MatchmakingState::Idle,
        "{direction} {name}"
      );
    }
  }

  #[test]
  fn lines_that_only_look_like_matchmaking_are_ignored() {
    let garbage = "[GCClient] Send msg (k_EMsgClientToGCStartMatchmakingX)
k_EMsgServerToGCMatchmakingStopped
[Client] Map: \"start
Map: \"start\"
";
    assert_eq!(matchmaking_after(garbage), Stage::Off);
    let queued = fold_phase(QUEUED, LivePhase::default());
    assert_eq!(fold_phase(garbage, queued).matchmaking.stage, Stage::Queued);
  }
}
