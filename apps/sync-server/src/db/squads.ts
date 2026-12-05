import type { Database } from "bun:sqlite";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@deadlock-mods/common";
import {
  type AddSquadPickInput,
  FRIEND_INVITATION_EXPIRY_HOURS,
  type IncomingFriendInvitation,
  MAX_SQUAD_MEMBERS,
  MAX_SQUAD_PICKS,
  MAX_SQUADS_PER_USER,
  type GameActivity,
  gameActivitySchema,
  mainHeroesSchema,
  mainPrioritiesSchema,
  type OwnLoadout,
  type Squad,
  type SquadMember,
  type UpdateProfileInput,
  type UpdateSquadPickInput,
  type UpdateStatusInput,
} from "@deadlock-mods/shared";
import { LimitReachedError } from "../errors";
import { type LoadoutRow, toOwnLoadout } from "./loadouts";

interface SquadRow {
  id: string;
  name: string;
  owner_steam_id: string;
  expires_at: number | null;
  created_at: number;
}

interface MemberRow {
  squad_id: string;
  steam_id: string;
  shares_skins: number;
  joined_at: number;
  last_seen_at: number | null;
  display_name: string | null;
  in_game_at: number | null;
  activity: string | null;
  mains: string | null;
  main_priorities: string | null;
}

interface SharedLoadoutRow extends LoadoutRow {
  squad_id: string;
  steam_id: string;
}

interface PickRow {
  squad_id: string;
  remote_id: string;
  added_by: string;
  note: string | null;
  added_at: number;
}

interface PickUserRow {
  squad_id: string;
  remote_id: string;
  steam_id: string;
}

interface FriendInvitationRow {
  squad_id: string;
  invitee_steam_id: string;
  expires_at: number;
}

interface IncomingInvitationRow {
  squad_id: string;
  name: string;
  inviter_steam_id: string;
  display_name: string | null;
  member_count: number;
  expires_at: number;
}

interface NewInvite {
  codeHash: string;
  expiresAt: number;
  maxUses: number | null;
}

const SEEN_WRITE_INTERVAL_MS = 30_000;
const MAX_LIVE_INVITES_PER_SQUAD = 10;
const MAX_INCOMING_INVITATIONS = 50;
const IN_GAME_TTL_MS = 3 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

const toIso = (timestamp: number) => new Date(timestamp).toISOString();

/** A new account starts hidden from friend lookups; the column default of 1 only covers accounts from before opt-in. */
export const ensureUser = (
  db: Database,
  steamId: string,
  now: number,
): void => {
  db.run(
    "INSERT INTO users (steam_id, created_at, discoverable) VALUES (?, ?, 0) ON CONFLICT DO NOTHING",
    [steamId, now],
  );
};

const parseMains = (stored: string | null): string[] | null => {
  if (stored === null) return null;
  try {
    const parsed = mainHeroesSchema.safeParse(JSON.parse(stored));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

type MainPriorities = NonNullable<SquadMember["mainPriorities"]>;

const parsePriorities = (stored: string | null): MainPriorities => {
  if (stored === null) return {};
  try {
    const parsed = mainPrioritiesSchema.safeParse(JSON.parse(stored));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
};

/** A tier only exists for a hero that is one of the mains. */
const keepMains = (
  priorities: MainPriorities,
  mains: string[] | null,
): MainPriorities | null => {
  const kept = Object.entries(priorities).filter(([hero]) =>
    mains?.includes(hero),
  );
  return kept.length > 0 ? Object.fromEntries(kept) : null;
};

/**
 * Fields left out of the input are untouched; an empty `mains` list or `mainPriorities` object clears them.
 * Priorities are kept only for heroes in the resulting mains.
 */
export const updateProfile = (
  db: Database,
  steamId: string,
  { displayName, mains, mainPriorities, discoverable }: UpdateProfileInput,
): void =>
  db.transaction(() => {
    if (displayName !== undefined) {
      db.run("UPDATE users SET display_name = ? WHERE steam_id = ?", [
        displayName,
        steamId,
      ]);
    }
    if (discoverable !== undefined) {
      db.run("UPDATE users SET discoverable = ? WHERE steam_id = ?", [
        discoverable ? 1 : 0,
        steamId,
      ]);
    }
    if (mains === undefined && mainPriorities === undefined) return;

    const stored = db
      .query<
        { mains: string | null; main_priorities: string | null },
        [string]
      >("SELECT mains, main_priorities FROM users WHERE steam_id = ?")
      .get(steamId);
    const nextMains =
      mains === undefined
        ? parseMains(stored?.mains ?? null)
        : [...new Set(mains)];
    if (mains !== undefined) {
      db.run("UPDATE users SET mains = ? WHERE steam_id = ?", [
        nextMains && nextMains.length > 0 ? JSON.stringify(nextMains) : null,
        steamId,
      ]);
    }
    const priorities = keepMains(
      mainPriorities ?? parsePriorities(stored?.main_priorities ?? null),
      nextMains,
    );
    db.run("UPDATE users SET main_priorities = ? WHERE steam_id = ?", [
      priorities && JSON.stringify(priorities),
      steamId,
    ]);
  })();

/** A caller the middleware could not record reads as hidden, like a new account. */
export const isDiscoverable = (db: Database, steamId: string): boolean =>
  db
    .query<{ discoverable: number }, [string]>(
      "SELECT discoverable FROM users WHERE steam_id = ?",
    )
    .get(steamId)?.discoverable === 1;

/** The ids among `steamIds` with an account that lets friends see it, in the order given. */
export const findSquadUsers = (
  db: Database,
  callerSteamId: string,
  steamIds: readonly string[],
): string[] => {
  const found = new Set(
    db
      .query<{ steam_id: string }, [string, string]>(
        "SELECT steam_id FROM users WHERE discoverable = 1 AND steam_id != ? AND steam_id IN (SELECT value FROM json_each(?))",
      )
      .all(callerSteamId, JSON.stringify(steamIds))
      .map((row) => row.steam_id),
  );
  return steamIds.filter((steamId) => found.has(steamId));
};

export const setInGame = (
  db: Database,
  steamId: string,
  { inGame, activity }: UpdateStatusInput,
  now: number,
): void => {
  db.run("UPDATE users SET in_game_at = ?, activity = ? WHERE steam_id = ?", [
    inGame ? now : null,
    inGame && activity ? JSON.stringify(activity) : null,
    steamId,
  ]);
};

/** Writes at most once per `SEEN_WRITE_INTERVAL_MS`, so a burst of requests costs one write. */
export const touchUser = (db: Database, steamId: string, now: number): void => {
  db.run(
    "UPDATE users SET last_seen_at = ? WHERE steam_id = ? AND (last_seen_at IS NULL OR last_seen_at <= ?)",
    [now, steamId, now - SEEN_WRITE_INTERVAL_MS],
  );
};

/** Expired squads are treated as gone, so they are purged before any squad access. Used-up invites are deleted on their last use. */
export const deleteExpired = (db: Database, now: number): void => {
  db.run("DELETE FROM squads WHERE expires_at <= ?", [now]);
  db.run("DELETE FROM squad_invites WHERE expires_at <= ?", [now]);
  db.run("DELETE FROM squad_friend_invitations WHERE expires_at <= ?", [now]);
};

/** A squad past its expiry counts as gone even while `deleteExpired` cannot purge it. */
const LIVE_SQUAD = "(s.expires_at IS NULL OR s.expires_at > $now)";

export const belongsToSquad = (
  db: Database,
  steamId: string,
  now: number,
): boolean =>
  db
    .query<{ steam_id: string }, { steamId: string; now: number }>(
      `SELECT m.steam_id FROM squad_members m JOIN squads s ON s.id = m.squad_id
       WHERE m.steam_id = $steamId AND ${LIVE_SQUAD} LIMIT 1`,
    )
    .get({ steamId, now }) !== null;

const assertCanJoinAnotherSquad = (db: Database, steamId: string): void => {
  const row = db
    .query<{ count: number }, [string]>(
      "SELECT COUNT(*) AS count FROM squad_members WHERE steam_id = ?",
    )
    .get(steamId);
  if ((row?.count ?? 0) >= MAX_SQUADS_PER_USER) {
    throw new LimitReachedError(
      `You can be in at most ${MAX_SQUADS_PER_USER} squads`,
    );
  }
};

const assertSquadHasRoom = (db: Database, squadId: string): void => {
  const row = db
    .query<{ count: number }, [string]>(
      "SELECT COUNT(*) AS count FROM squad_members WHERE squad_id = ?",
    )
    .get(squadId);
  if ((row?.count ?? 0) >= MAX_SQUAD_MEMBERS) {
    throw new LimitReachedError(
      `A squad can have at most ${MAX_SQUAD_MEMBERS} members`,
    );
  }
};

const insertMember = (
  db: Database,
  squadId: string,
  steamId: string,
  now: number,
): void => {
  db.run(
    "INSERT INTO squad_members (squad_id, steam_id, joined_at) VALUES (?, ?, ?)",
    [squadId, steamId, now],
  );
};

const deleteFriendInvitation = (
  db: Database,
  squadId: string,
  steamId: string,
): void => {
  db.run(
    "DELETE FROM squad_friend_invitations WHERE squad_id = ? AND invitee_steam_id = ?",
    [squadId, steamId],
  );
};

export const insertInvite = (
  db: Database,
  squadId: string,
  invite: NewInvite,
  now: number,
): void => {
  const live = db
    .query<{ count: number }, [string, number]>(
      "SELECT COUNT(*) AS count FROM squad_invites WHERE squad_id = ? AND expires_at > ?",
    )
    .get(squadId, now);
  if ((live?.count ?? 0) >= MAX_LIVE_INVITES_PER_SQUAD) {
    throw new LimitReachedError(
      `A squad can have at most ${MAX_LIVE_INVITES_PER_SQUAD} live invites`,
    );
  }
  db.run(
    "INSERT INTO squad_invites (code_hash, squad_id, expires_at, max_uses, created_at) VALUES (?, ?, ?, ?, ?)",
    [invite.codeHash, squadId, invite.expiresAt, invite.maxUses, now],
  );
};

export const createSquad = (
  db: Database,
  owner: { steamId: string; name: string; expiresAt: number | null },
  invite: NewInvite,
  now: number,
): string =>
  db.transaction(() => {
    assertCanJoinAnotherSquad(db, owner.steamId);
    const squadId = crypto.randomUUID();
    db.run(
      "INSERT INTO squads (id, name, owner_steam_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
      [squadId, owner.name, owner.steamId, owner.expiresAt, now],
    );
    insertMember(db, squadId, owner.steamId, now);
    insertInvite(db, squadId, invite, now);
    return squadId;
  })();

/** Non-members get the same 404 as a missing squad so ids cannot be probed. */
const requireMembership = (
  db: Database,
  squadId: string,
  steamId: string,
  now: number,
): SquadRow => {
  const squad = db
    .query<SquadRow, { squadId: string; steamId: string; now: number }>(
      `SELECT s.id, s.name, s.owner_steam_id, s.expires_at, s.created_at
       FROM squads s JOIN squad_members m ON m.squad_id = s.id
       WHERE s.id = $squadId AND m.steam_id = $steamId AND ${LIVE_SQUAD}`,
    )
    .get({ squadId, steamId, now });
  if (!squad) throw new NotFoundError("Squad not found");
  return squad;
};

export const requireOwnership = (
  db: Database,
  squadId: string,
  steamId: string,
  now: number,
): void => {
  const squad = requireMembership(db, squadId, steamId, now);
  if (squad.owner_steam_id !== steamId) {
    throw new ForbiddenError("Only the squad owner can do this");
  }
};

/** Returns the squad id, or null when the code matches no usable invite. */
export const joinSquad = (
  db: Database,
  steamId: string,
  codeHash: string,
  now: number,
): string | null =>
  db.transaction(() => {
    const invite = db
      .query<{ squad_id: string }, { codeHash: string; now: number }>(
        `SELECT i.squad_id FROM squad_invites i JOIN squads s ON s.id = i.squad_id
         WHERE i.code_hash = $codeHash AND i.expires_at > $now AND (i.max_uses IS NULL OR i.uses < i.max_uses)
           AND ${LIVE_SQUAD}`,
      )
      .get({ codeHash, now });
    if (!invite) return null;

    deleteFriendInvitation(db, invite.squad_id, steamId);
    const alreadyMember = db
      .query<{ steam_id: string }, [string, string]>(
        "SELECT steam_id FROM squad_members WHERE squad_id = ? AND steam_id = ?",
      )
      .get(invite.squad_id, steamId);
    if (alreadyMember) return invite.squad_id;

    assertSquadHasRoom(db, invite.squad_id);
    assertCanJoinAnotherSquad(db, steamId);
    db.run("UPDATE squad_invites SET uses = uses + 1 WHERE code_hash = ?", [
      codeHash,
    ]);
    db.run(
      "DELETE FROM squad_invites WHERE code_hash = ? AND uses >= max_uses",
      [codeHash],
    );
    insertMember(db, invite.squad_id, steamId, now);
    return invite.squad_id;
  })();

/**
 * An owner who leaves hands the squad to the longest-standing member who `canOwn`;
 * without one, or when the last member leaves, the squad is deleted.
 */
export const leaveSquad = (
  db: Database,
  squadId: string,
  steamId: string,
  canOwn: (steamId: string) => boolean,
  now: number,
) =>
  db.transaction(() => {
    const squad = requireMembership(db, squadId, steamId, now);
    db.run("DELETE FROM squad_members WHERE squad_id = ? AND steam_id = ?", [
      squadId,
      steamId,
    ]);
    db.run(
      "DELETE FROM squad_friend_invitations WHERE squad_id = ? AND inviter_steam_id = ?",
      [squadId, steamId],
    );
    if (squad.owner_steam_id !== steamId) return;

    const heir = db
      .query<{ steam_id: string }, [string]>(
        "SELECT steam_id FROM squad_members WHERE squad_id = ? ORDER BY joined_at, steam_id",
      )
      .all(squadId)
      .find((member) => canOwn(member.steam_id));
    if (heir) {
      db.run("UPDATE squads SET owner_steam_id = ? WHERE id = ?", [
        heir.steam_id,
        squadId,
      ]);
    } else {
      db.run("DELETE FROM squads WHERE id = ?", [squadId]);
    }
  })();

export const deleteSquad = (
  db: Database,
  squadId: string,
  steamId: string,
  now: number,
) =>
  db.transaction(() => {
    requireOwnership(db, squadId, steamId, now);
    db.run("DELETE FROM squads WHERE id = ?", [squadId]);
  })();

export const kickMember = (
  db: Database,
  squadId: string,
  ownerSteamId: string,
  memberSteamId: string,
  now: number,
) =>
  db.transaction(() => {
    requireOwnership(db, squadId, ownerSteamId, now);
    if (memberSteamId === ownerSteamId) {
      throw new ValidationError("Leave the squad instead of kicking yourself");
    }
    const { changes } = db.run(
      "DELETE FROM squad_members WHERE squad_id = ? AND steam_id = ?",
      [squadId, memberSteamId],
    );
    if (changes === 0) throw new NotFoundError("Member not found");
    deleteFriendInvitation(db, squadId, memberSteamId);
    // A kicked member may still hold a live code, so the owner re-invites with fresh ones
    db.run("DELETE FROM squad_invites WHERE squad_id = ?", [squadId]);
  })();

/** Adding a mod already picked keeps the first pick, so it never counts against the cap. */
export const addSquadPick = (
  db: Database,
  squadId: string,
  steamId: string,
  { remoteId, note }: AddSquadPickInput,
  now: number,
): boolean =>
  db.transaction(() => {
    requireMembership(db, squadId, steamId, now);
    const exists = db
      .query<{ remote_id: string }, [string, string]>(
        "SELECT remote_id FROM squad_picks WHERE squad_id = ? AND remote_id = ?",
      )
      .get(squadId, remoteId);
    if (exists) return false;
    const row = db
      .query<{ count: number }, [string]>(
        "SELECT COUNT(*) AS count FROM squad_picks WHERE squad_id = ?",
      )
      .get(squadId);
    if ((row?.count ?? 0) >= MAX_SQUAD_PICKS) {
      throw new LimitReachedError(
        `A squad can have at most ${MAX_SQUAD_PICKS} picks`,
      );
    }
    db.run(
      "INSERT INTO squad_picks (squad_id, remote_id, added_by, note, added_at) VALUES (?, ?, ?, ?, ?)",
      [squadId, remoteId, steamId, note || null, now],
    );
    return true;
  })();

const requirePickManager = (
  db: Database,
  squadId: string,
  steamId: string,
  remoteId: string,
  now: number,
): void => {
  const squad = requireMembership(db, squadId, steamId, now);
  const pick = db
    .query<{ added_by: string }, [string, string]>(
      "SELECT added_by FROM squad_picks WHERE squad_id = ? AND remote_id = ?",
    )
    .get(squadId, remoteId);
  if (!pick) throw new NotFoundError("Pick not found");
  if (pick.added_by !== steamId && squad.owner_steam_id !== steamId) {
    throw new ForbiddenError(
      "Only the member who added it or the owner can change a pick",
    );
  }
};

export const removeSquadPick = (
  db: Database,
  squadId: string,
  steamId: string,
  remoteId: string,
  now: number,
): void =>
  db.transaction(() => {
    requirePickManager(db, squadId, steamId, remoteId, now);
    db.run("DELETE FROM squad_picks WHERE squad_id = ? AND remote_id = ?", [
      squadId,
      remoteId,
    ]);
  })();

export const updateSquadPickNote = (
  db: Database,
  squadId: string,
  steamId: string,
  remoteId: string,
  { note }: UpdateSquadPickInput,
  now: number,
): void =>
  db.transaction(() => {
    requirePickManager(db, squadId, steamId, remoteId, now);
    db.run(
      "UPDATE squad_picks SET note = ? WHERE squad_id = ? AND remote_id = ?",
      [note || null, squadId, remoteId],
    );
  })();

/**
 * Replaces the picks of the squad the caller uses; ids that are not picks of the squad are skipped,
 * and nothing is kept while the caller does not share skins in it.
 */
export const setPickUses = (
  db: Database,
  squadId: string,
  steamId: string,
  remoteIds: readonly string[],
  now: number,
): void =>
  db.transaction(() => {
    requireMembership(db, squadId, steamId, now);
    db.run("DELETE FROM squad_pick_users WHERE squad_id = ? AND steam_id = ?", [
      squadId,
      steamId,
    ]);
    for (const remoteId of new Set(remoteIds)) {
      db.run(
        `INSERT INTO squad_pick_users (squad_id, remote_id, steam_id, updated_at)
         SELECT p.squad_id, p.remote_id, m.steam_id, ?
         FROM squad_picks p
         JOIN squad_members m ON m.squad_id = p.squad_id AND m.steam_id = ? AND m.shares_skins = 1
         WHERE p.squad_id = ? AND p.remote_id = ?`,
        [now, steamId, squadId, remoteId],
      );
    }
  })();

/**
 * Members and the owner are skipped. A re-sent invitation keeps its expiry and any decline;
 * only one the owner revoked starts over, with the decline still kept, so the owner's view
 * never shows whether an invitee declined.
 */
export const inviteFriends = (
  db: Database,
  squadId: string,
  ownerSteamId: string,
  steamIds: readonly string[],
  now: number,
): void =>
  db.transaction(() => {
    requireOwnership(db, squadId, ownerSteamId, now);
    db.run(
      "DELETE FROM squad_friend_invitations WHERE squad_id = ? AND expires_at <= ?",
      [squadId, now],
    );
    const members = new Set(
      db
        .query<{ steam_id: string }, [string]>(
          "SELECT steam_id FROM squad_members WHERE squad_id = ?",
        )
        .all(squadId)
        .map((member) => member.steam_id),
    );
    const visible = new Set(
      db
        .query<{ invitee_steam_id: string }, [string]>(
          "SELECT invitee_steam_id FROM squad_friend_invitations WHERE squad_id = ? AND revoked_at IS NULL",
        )
        .all(squadId)
        .map((invitation) => invitation.invitee_steam_id),
    );
    const invitees = [...new Set(steamIds)].filter((id) => !members.has(id));
    const added = invitees.filter((id) => !visible.has(id)).length;
    if (visible.size + added > MAX_SQUAD_MEMBERS) {
      throw new LimitReachedError(
        `A squad can have at most ${MAX_SQUAD_MEMBERS} invitations`,
      );
    }
    const expiresAt = now + FRIEND_INVITATION_EXPIRY_HOURS * HOUR_MS;
    for (const invitee of invitees) {
      db.run(
        `INSERT INTO squad_friend_invitations (squad_id, invitee_steam_id, inviter_steam_id, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (squad_id, invitee_steam_id) DO UPDATE SET
           inviter_steam_id = excluded.inviter_steam_id,
           expires_at = CASE WHEN revoked_at IS NULL THEN expires_at ELSE excluded.expires_at END,
           created_at = CASE WHEN revoked_at IS NULL THEN created_at ELSE excluded.created_at END,
           revoked_at = NULL`,
        [squadId, invitee, ownerSteamId, expiresAt, now],
      );
    }
  })();

/** A declined invitation is kept, hidden, so that sending it again does not show it to the invitee. */
export const revokeFriendInvitation = (
  db: Database,
  squadId: string,
  ownerSteamId: string,
  inviteeSteamId: string,
  now: number,
): void =>
  db.transaction(() => {
    requireOwnership(db, squadId, ownerSteamId, now);
    db.run(
      "DELETE FROM squad_friend_invitations WHERE squad_id = ? AND invitee_steam_id = ? AND declined_at IS NULL",
      [squadId, inviteeSteamId],
    );
    db.run(
      "UPDATE squad_friend_invitations SET revoked_at = ? WHERE squad_id = ? AND invitee_steam_id = ?",
      [now, squadId, inviteeSteamId],
    );
  })();

/** Skips squads the caller already belongs to, which an invitation left by an older server can point at. */
export const listIncomingInvitations = (
  db: Database,
  steamId: string,
  now: number,
): IncomingFriendInvitation[] =>
  db
    .query<IncomingInvitationRow, [string, number]>(
      `SELECT i.squad_id, s.name, i.inviter_steam_id, u.display_name, i.expires_at,
         (SELECT COUNT(*) FROM squad_members m WHERE m.squad_id = i.squad_id) AS member_count
       FROM squad_friend_invitations i
       JOIN squads s ON s.id = i.squad_id
       LEFT JOIN users u ON u.steam_id = i.inviter_steam_id
       WHERE i.invitee_steam_id = ?1 AND i.declined_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > ?2
         AND (s.expires_at IS NULL OR s.expires_at > ?2)
         AND NOT EXISTS (SELECT 1 FROM squad_members m WHERE m.squad_id = i.squad_id AND m.steam_id = ?1)
       ORDER BY i.created_at, i.squad_id
       LIMIT ${MAX_INCOMING_INVITATIONS}`,
    )
    .all(steamId, now)
    .map((row) => ({
      squadId: row.squad_id,
      squadName: row.name,
      inviterSteamId: row.inviter_steam_id,
      inviterDisplayName: row.display_name,
      memberCount: row.member_count,
      expiresAt: toIso(row.expires_at),
    }));

/** Accepting as a member already succeeds, so a retried or stale accept is harmless. */
export const acceptFriendInvitation = (
  db: Database,
  squadId: string,
  steamId: string,
  now: number,
): void =>
  db.transaction(() => {
    const alreadyMember = db
      .query<{ steam_id: string }, [string, string]>(
        "SELECT steam_id FROM squad_members WHERE squad_id = ? AND steam_id = ?",
      )
      .get(squadId, steamId);
    if (!alreadyMember) {
      const invitation = db
        .query<
          { squad_id: string },
          { squadId: string; steamId: string; now: number }
        >(
          `SELECT i.squad_id FROM squad_friend_invitations i JOIN squads s ON s.id = i.squad_id
           WHERE i.squad_id = $squadId AND i.invitee_steam_id = $steamId AND i.declined_at IS NULL
             AND i.revoked_at IS NULL AND i.expires_at > $now AND ${LIVE_SQUAD}`,
        )
        .get({ squadId, steamId, now });
      if (!invitation) throw new NotFoundError("Invitation not found");
      assertSquadHasRoom(db, squadId);
      assertCanJoinAnotherSquad(db, steamId);
      insertMember(db, squadId, steamId, now);
    }
    deleteFriendInvitation(db, squadId, steamId);
  })();

export const declineFriendInvitation = (
  db: Database,
  squadId: string,
  steamId: string,
  now: number,
): void => {
  db.run(
    "UPDATE squad_friend_invitations SET declined_at = ? WHERE squad_id = ? AND invitee_steam_id = ? AND declined_at IS NULL",
    [now, squadId, steamId],
  );
};

export const setSharesSkins = (
  db: Database,
  squadId: string,
  steamId: string,
  sharesSkins: boolean,
  now: number,
): void =>
  db.transaction(() => {
    requireMembership(db, squadId, steamId, now);
    db.run(
      "UPDATE squad_members SET shares_skins = ? WHERE squad_id = ? AND steam_id = ?",
      [sharesSkins ? 1 : 0, squadId, steamId],
    );
    if (!sharesSkins) {
      db.run(
        "DELETE FROM squad_pick_users WHERE squad_id = ? AND steam_id = ?",
        [squadId, steamId],
      );
    }
  })();

/**
 * The only path to another user's loadout and last-seen time: both are returned
 * solely for members who share skins in a squad the caller also belongs to, and
 * for the caller themself, as is the in-game status, which goes stale on its own
 * when the manager stops reporting. Display names and mains are shown for every member so squads stay identifiable.
 */
const isInGame = (member: MemberRow, now: number): boolean =>
  member.in_game_at !== null &&
  member.last_seen_at !== null &&
  now - member.in_game_at <= IN_GAME_TTL_MS &&
  now - member.last_seen_at <= IN_GAME_TTL_MS;

const parseActivity = (stored: string | null): GameActivity | null => {
  if (stored === null) return null;
  try {
    const parsed = gameActivitySchema.safeParse(JSON.parse(stored));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

export const listSquads = (
  db: Database,
  steamId: string,
  now: number,
  onlySquadId: string | null = null,
): Squad[] => {
  const params = { steamId, squadId: onlySquadId };
  const squads = db
    .query<SquadRow, typeof params & { now: number }>(
      `SELECT s.id, s.name, s.owner_steam_id, s.expires_at, s.created_at
       FROM squads s JOIN squad_members me ON me.squad_id = s.id AND me.steam_id = $steamId
       WHERE ($squadId IS NULL OR s.id = $squadId) AND ${LIVE_SQUAD}
       ORDER BY s.created_at, s.id`,
    )
    .all({ ...params, now });
  const members = Map.groupBy(
    db
      .query<MemberRow, typeof params>(
        `SELECT m.squad_id, m.steam_id, m.shares_skins, m.joined_at, u.last_seen_at, u.display_name, u.in_game_at, u.activity, u.mains, u.main_priorities
         FROM squad_members me JOIN squad_members m ON m.squad_id = me.squad_id
         JOIN users u ON u.steam_id = m.steam_id
         WHERE me.steam_id = $steamId AND ($squadId IS NULL OR me.squad_id = $squadId)
         ORDER BY m.joined_at, m.steam_id`,
      )
      .all(params),
    (member) => member.squad_id,
  );
  const loadouts = new Map<string, OwnLoadout | null>(
    db
      .query<SharedLoadoutRow, typeof params>(
        `SELECT m.squad_id, m.steam_id, l.loadout, l.revision, l.updated_at
         FROM squad_members me
         JOIN squad_members m ON m.squad_id = me.squad_id AND m.shares_skins = 1
         JOIN loadouts l ON l.steam_id = m.steam_id
         WHERE me.steam_id = $steamId AND ($squadId IS NULL OR me.squad_id = $squadId)`,
      )
      .all(params)
      .map((row) => [`${row.squad_id}:${row.steam_id}`, toOwnLoadout(row)]),
  );
  const picks = Map.groupBy(
    db
      .query<PickRow, typeof params>(
        `SELECT p.squad_id, p.remote_id, p.added_by, p.note, p.added_at
         FROM squad_members me JOIN squad_picks p ON p.squad_id = me.squad_id
         WHERE me.steam_id = $steamId AND ($squadId IS NULL OR me.squad_id = $squadId)
         ORDER BY p.added_at, p.remote_id`,
      )
      .all(params),
    (pick) => pick.squad_id,
  );
  // Members who stopped sharing skins in the squad are left out, like their loadouts.
  const pickUsers = Map.groupBy(
    db
      .query<PickUserRow, typeof params>(
        `SELECT u.squad_id, u.remote_id, u.steam_id
         FROM squad_members me
         JOIN squad_pick_users u ON u.squad_id = me.squad_id
         JOIN squad_members m ON m.squad_id = u.squad_id AND m.steam_id = u.steam_id AND m.shares_skins = 1
         WHERE me.steam_id = $steamId AND ($squadId IS NULL OR me.squad_id = $squadId)
         ORDER BY u.steam_id`,
      )
      .all(params),
    (user) => `${user.squad_id}:${user.remote_id}`,
  );
  const invitations = Map.groupBy(
    db
      .query<FriendInvitationRow, typeof params & { now: number }>(
        `SELECT i.squad_id, i.invitee_steam_id, i.expires_at
         FROM squads s JOIN squad_friend_invitations i ON i.squad_id = s.id
         WHERE s.owner_steam_id = $steamId AND ($squadId IS NULL OR s.id = $squadId)
           AND i.revoked_at IS NULL AND i.expires_at > $now
         ORDER BY i.invitee_steam_id`,
      )
      .all({ ...params, now }),
    (invitation) => invitation.squad_id,
  );

  return squads.map((squad) => ({
    id: squad.id,
    name: squad.name,
    ownerSteamId: squad.owner_steam_id,
    expiresAt: squad.expires_at === null ? null : toIso(squad.expires_at),
    createdAt: toIso(squad.created_at),
    members: (members.get(squad.id) ?? []).map((member): SquadMember => {
      const visible = member.shares_skins === 1 || member.steam_id === steamId;
      const inGame = visible ? isInGame(member, now) : null;
      const mains = parseMains(member.mains);
      return {
        steamId: member.steam_id,
        sharesSkins: member.shares_skins === 1,
        joinedAt: toIso(member.joined_at),
        loadout: loadouts.get(`${squad.id}:${member.steam_id}`) ?? null,
        lastSeenAt:
          member.last_seen_at !== null &&
          (member.shares_skins === 1 || member.steam_id === steamId)
            ? toIso(member.last_seen_at)
            : null,
        displayName: member.display_name,
        mains,
        mainPriorities: keepMains(
          parsePriorities(member.main_priorities),
          mains,
        ),
        inGame,
        activity: inGame ? parseActivity(member.activity) : null,
      };
    }),
    picks: (picks.get(squad.id) ?? []).map((pick) => ({
      remoteId: pick.remote_id,
      note: pick.note,
      addedBy: pick.added_by,
      addedAt: toIso(pick.added_at),
      usedBy: (pickUsers.get(`${squad.id}:${pick.remote_id}`) ?? []).map(
        (user) => user.steam_id,
      ),
    })),
    invitations:
      squad.owner_steam_id === steamId
        ? (invitations.get(squad.id) ?? []).map((invitation) => ({
            steamId: invitation.invitee_steam_id,
            expiresAt: toIso(invitation.expires_at),
          }))
        : undefined,
  }));
};

export const getSquad = (
  db: Database,
  steamId: string,
  squadId: string,
  now: number,
): Squad => {
  const [squad] = listSquads(db, steamId, now, squadId);
  if (!squad) throw new NotFoundError("Squad not found");
  return squad;
};
