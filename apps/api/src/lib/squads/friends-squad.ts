import type {
  SquadFriendRow,
  SquadPerson,
  SquadProfileRow,
} from "@deadlock-mods/database";
import {
  DMM_FRIENDS_SQUAD_ID,
  type Friend,
  type GameActivity,
  gameActivitySchema,
  loadoutSchema,
  mainHeroesSchema,
  mainPrioritiesSchema,
  type OwnLoadout,
  type Squad,
  type SquadMember,
} from "@deadlock-mods/shared";

/** A few missed status heartbeats from the desktop before a member counts as out of game. */
const IN_GAME_TTL_MS = 3 * 60 * 1000;
/** A few missed polls from the desktop before a member counts as offline. */
const ONLINE_TTL_MS = 3 * 60 * 1000;
/** Well inside `ONLINE_TTL_MS`, so throttled writes never make a polling user look offline. */
export const SEEN_WRITE_INTERVAL_MS = 60 * 1000;
/** Teammates count while the reports are about as fresh as an in-game status. */
const CO_PLAYERS_TTL_MS = IN_GAME_TTL_MS;

type MainPriorities = NonNullable<SquadMember["mainPriorities"]>;

const isFresh = (at: Date | null, ttlMs: number, now: Date) =>
  at !== null && now.getTime() - at.getTime() < ttlMs;

const parseMains = (profile: SquadProfileRow | null): string[] | null => {
  const parsed = mainHeroesSchema.safeParse(profile?.mains);
  return parsed.success && parsed.data.length > 0 ? parsed.data : null;
};

const keptPriorities = (
  profile: SquadProfileRow | null,
  mains: string[] | null,
): MainPriorities | null => {
  const parsed = mainPrioritiesSchema.safeParse(profile?.mainPriorities ?? {});
  if (!parsed.success) return null;
  const kept = Object.entries(parsed.data).filter(([hero]) =>
    mains?.includes(hero),
  );
  return kept.length > 0 ? Object.fromEntries(kept) : null;
};

const parseActivity = (
  profile: SquadProfileRow | null,
): GameActivity | null => {
  const parsed = gameActivitySchema.safeParse(profile?.activity);
  return parsed.success ? parsed.data : null;
};

/** Null when nothing was published, or the stored loadout no longer passes the schema. */
const toOwnLoadout = (profile: SquadProfileRow | null): OwnLoadout | null => {
  if (!profile?.loadout || !profile.loadoutUpdatedAt) return null;
  const parsed = loadoutSchema.safeParse(profile.loadout);
  if (!parsed.success) return null;
  return {
    revision: profile.loadoutRevision,
    updatedAt: profile.loadoutUpdatedAt.toISOString(),
    loadout: parsed.data,
  };
};

const reportsTeammate = (
  profile: SquadProfileRow | null,
  steamId: string,
  now: Date,
): boolean =>
  isFresh(profile?.coPlayersAt ?? null, CO_PLAYERS_TTL_MS, now) &&
  (profile?.coPlayers ?? []).includes(steamId);

/** Both sides must report the other as a teammate, so no one can claim to play with someone alone. */
export const arePlayingTogether = (
  caller: { steamId: string; profile: SquadProfileRow | null },
  friend: { steamId: string; profile: SquadProfileRow | null },
  now: Date,
): boolean =>
  reportsTeammate(caller.profile, friend.steamId, now) &&
  reportsTeammate(friend.profile, caller.steamId, now);

const isInGame = (profile: SquadProfileRow | null, now: Date) =>
  isFresh(profile?.inGameAt ?? null, IN_GAME_TTL_MS, now);

type MemberSource = Pick<SquadPerson, "steamId" | "name"> & {
  profile: SquadProfileRow | null;
  joinedAt: Date;
};

const toMember = (
  { steamId, name, profile, joinedAt }: MemberSource,
  now: Date,
): SquadMember => {
  const sharesSkins = profile?.sharesSkins ?? true;
  const inGame = isInGame(profile, now);
  const mains = parseMains(profile);
  return {
    steamId,
    sharesSkins,
    joinedAt: joinedAt.toISOString(),
    loadout: sharesSkins ? toOwnLoadout(profile) : null,
    lastSeenAt: profile?.lastSeenAt?.toISOString() ?? null,
    displayName: profile?.displayName ?? name,
    mains,
    mainPriorities: keptPriorities(profile, mains),
    inGame,
    activity: inGame ? parseActivity(profile) : null,
  };
};

/**
 * The one squad the DMM backend lists: the caller first, then their accepted friends.
 * It never expires and has no picks or invitations, which the DMM backend does not offer.
 */
export const toFriendsSquad = (
  caller: Pick<SquadPerson, "steamId" | "name"> & {
    profile: SquadProfileRow | null;
  },
  friends: readonly SquadFriendRow[],
  now: Date,
): Squad => ({
  id: DMM_FRIENDS_SQUAD_ID,
  name: "Friends",
  ownerSteamId: caller.steamId,
  expiresAt: null,
  createdAt: now.toISOString(),
  members: [
    toMember({ ...caller, joinedAt: now }, now),
    ...friends.map((friend) => ({
      ...toMember({ ...friend, joinedAt: friend.since }, now),
      playingWithMe: arePlayingTogether(caller, friend, now),
    })),
  ],
  picks: [],
});

export const toFriend = (
  caller: { steamId: string; profile: SquadProfileRow | null },
  friend: SquadFriendRow,
  now: Date,
): Friend => {
  const inGame = isInGame(friend.profile, now);
  return {
    steamId: friend.steamId,
    name: friend.profile?.displayName ?? friend.name,
    avatarUrl: friend.image,
    online: isFresh(friend.profile?.lastSeenAt ?? null, ONLINE_TTL_MS, now),
    inGame,
    activity: inGame ? parseActivity(friend.profile) : null,
    playingWithMe: arePlayingTogether(caller, friend, now),
    since: friend.since.toISOString(),
  };
};
