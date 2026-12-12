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
  /// Queued, or in a match this client did not start, until back in the hideout.
  Active,
  /// In a party someone else leads: its matches start without a line in this
  /// client's log, so it counts as matchmaking until the player leaves it.
  Member,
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

/// Folds the log's matchmaking events into a [`MatchmakingState`].
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(super) struct MatchmakingTracker {
  stage: Stage,
  /// This client started the match about to load: a private lobby it leads or
  /// a bot match. Cleared when the hideout loads.
  own_match_start: bool,
  party: Party,
}

impl MatchmakingTracker {
  pub(super) fn state(&self) -> MatchmakingState {
    if self.party == Party::Member {
      MatchmakingState::Member
    } else if self.stage == Stage::Off {
      MatchmakingState::Idle
    } else {
      MatchmakingState::Active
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

  pub(super) fn party_message(&mut self, sent: bool, name: &str) {
    self.party = self.party.after_message(sent, name);
    if sent && name == "ClientToGCPartyStartMatch" {
      self.own_match_start = true;
    }
  }

  pub(super) fn bot_match(&mut self) {
    self.own_match_start = true;
  }

  pub(super) fn map_loaded(&mut self, name: &str) {
    self.stage = match (self.stage, name) {
      (Stage::Matched, "dl_hideout") => Stage::Off,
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
  use crate::live_match::{LivePhase, fold_phase};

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
  const LEAVE: &str =
    "12/01 16:13:01 [GCClient] Send msg 9125 (k_EMsgClientToGCPartyLeave), 26 bytes";
  const JOIN: &str =
    "12/01 16:13:05 [GCClient] Send msg 9127 (k_EMsgClientToGCPartyJoinViaCode), 30 bytes";
  const CANCEL: &str = "[GCClient] Send msg 9012 (k_EMsgClientToGCStopMatchmaking), 8 bytes";

  fn guard_after(log: &str) -> MatchmakingState {
    fold_phase(log, LivePhase::default()).matchmaking.state()
  }

  #[test]
  fn a_private_lobby_the_player_starts_never_holds_the_guard() {
    let in_match = fold_phase(PRIVATE_MATCH, LivePhase::default());
    assert_eq!(in_match.matchmaking.state(), MatchmakingState::Idle);
    assert_eq!(
      fold_phase(BACK_IN_HIDEOUT, in_match).matchmaking.state(),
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
      assert_eq!(found.matchmaking.state(), MatchmakingState::Idle, "{stop}");
      let lobby = fold_phase(CREATED, found);
      assert_eq!(
        lobby.matchmaking.state(),
        MatchmakingState::Active,
        "{stop}"
      );
      // Only the hideout releases it.
      let stopped_again = fold_phase(stop, lobby);
      assert_eq!(
        stopped_again.matchmaking.state(),
        MatchmakingState::Active,
        "{stop}"
      );
      assert_eq!(
        fold_phase(HIDEOUT_MAP, stopped_again).matchmaking.state(),
        MatchmakingState::Idle
      );
    }
  }

  #[test]
  fn a_party_member_holds_the_guard_until_leaving() {
    let member = fold_phase(&format!("{HIDEOUT_MAP}\n{JOIN}\n"), LivePhase::default());
    assert_eq!(member.matchmaking.state(), MatchmakingState::Member);
    // The leader's match reaches the member as a lobby line and a map load.
    let in_match = fold_phase(&format!("{CREATED}\n{MATCH_MAP}\n{HIDEOUT_MAP}\n"), member);
    assert_eq!(in_match.matchmaking.state(), MatchmakingState::Member);
    assert_eq!(
      fold_phase(LEAVE, in_match).matchmaking.state(),
      MatchmakingState::Idle
    );
  }

  #[test]
  fn a_party_whose_leader_is_unknown_holds_the_guard() {
    let ready = "[GCClient] Send msg 9142 (k_EMsgClientToGCPartySetReadyState), 36 bytes";
    assert_eq!(guard_after(ready), MatchmakingState::Member);
    // The leader's own party messages keep it the leader.
    let create = "[GCClient] Send msg 9123 (k_EMsgClientToGCPartyCreate), 269 bytes";
    assert_eq!(
      guard_after(&format!("{create}\n{ready}\n")),
      MatchmakingState::Idle
    );
    // A reply is not something the player did.
    let reply = "[GCClient] Recv msg 9128 (k_EMsgClientToGCPartyJoinResponse), 19 bytes";
    assert_eq!(guard_after(reply), MatchmakingState::Idle);
  }

  fn gc(direction: &str, name: &str) -> String {
    format!("12/01 16:20:00 [GCClient] {direction} msg 9000 (k_EMsg{name}), 20 bytes\n")
  }

  fn party_after(log: &str) -> Party {
    fold_phase(log, LivePhase::default()).matchmaking.party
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
