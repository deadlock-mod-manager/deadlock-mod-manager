import type { LoadoutMod, ModDto, Squad } from "@deadlock-mods/shared";
import { isDownloadInProgress, isOnDisk } from "@/lib/download/status";
import type { HeroSelectableMod } from "@/lib/mods/hero-mods";
import {
  selectMemberReception,
  selectReceptionAnswered,
  type SquadsState,
} from "@/lib/store/slices/squads";
import { type LocalMod, ModStatus } from "@/types/mods";
import { heroActiveSkins } from "./hero-active-skins";
import { type MainPriorities, pruneMainPriorities } from "./main-priorities";
import { memberPresence, type Presence } from "./presence";
import type { ProvenanceRecord } from "./provenance";
import { dismissedKey, parseDismissedKey } from "./reconcile";
import type {
  MemberMode,
  ModVerdict,
  Offer,
  ReconciliationPlan,
  SquadMemberState,
} from "./reconcile.types";
import { isSkinForHero } from "./skin-for-hero";

const STRICTNESS = { ignore: 0, ask: 1, auto: 2 } satisfies Record<
  MemberMode,
  number
>;

const PRESENCE_RANK = { offline: 0, unknown: 1, online: 2 } satisfies Record<
  Presence,
  number
>;

const joinTime = (joinedAt: string) => Date.parse(joinedAt) || 0;

/** Undefined when none is raised; older servers send neither field. */
const memberPriorities = (
  member: Pick<Squad["members"][number], "mains" | "mainPriorities">,
): MainPriorities | undefined => {
  const priorities = pruneMainPriorities(
    member.mains ?? [],
    member.mainPriorities ?? {},
  );
  return Object.keys(priorities).length > 0 ? priorities : undefined;
};

export type ReceptionSettings = Pick<
  SquadsState,
  "memberReception" | "receptionDefault" | "askOnlySquads" | "onlyWhenOnline"
>;

const memberFacts = (member: Squad["members"][number], now: number) => {
  const phase = member.activity?.phase;
  return {
    published: member.sharesSkins ? member.loadout : null,
    presence: memberPresence(member.lastSeenAt, now),
    priorities: memberPriorities(member),
    playingWithMe: member.playingWithMe,
    inMatchOrQueue: phase === "match" || phase === "queue",
  };
};

/** Changes whenever reception would read two squads responses differently; a last-seen heartbeat alone does not change it. */
export const receptionSignature = (
  squads: readonly Squad[],
  now: number,
): string =>
  squads
    .flatMap((squad) =>
      squad.members.map((member) => {
        const { published, ...facts } = memberFacts(member, now);
        return JSON.stringify([
          squad.id,
          member.steamId,
          published?.revision ?? null,
          facts,
        ]);
      }),
    )
    .sort()
    .join();

type SeenMember = Omit<SquadMemberState, "online"> & {
  joinedAt: number;
  presence: Presence;
  /** Undefined from self-hosted servers. */
  playingWithMe: boolean | undefined;
  inMatchOrQueue: boolean;
};

/**
 * The DMM backend confirms a friend plays with the user from the user's own live team, which
 * only exists while the game runs. Before that, as at launch, an online friend who is not
 * already in a match or queue without the user is the best guess.
 */
const countsAsOnline = (
  { playingWithMe, presence, inMatchOrQueue }: SeenMember,
  gameRunning: boolean,
  onlyWhenOnline: boolean,
): boolean => {
  if (playingWithMe === undefined) {
    return !onlyWhenOnline || presence !== "offline";
  }
  if (gameRunning) return playingWithMe;
  if (playingWithMe) return true;
  return presence !== "offline" && !inMatchOrQueue;
};

/**
 * Everyone else in the user's squads, in join order. A member met in several
 * squads counts once, with the strictest reception picked for them there and
 * the most recent sign of life.
 */
export const squadMembers = (
  squads: readonly Squad[],
  selfSteamId: string,
  settings: ReceptionSettings,
  now: number,
  gameRunning: boolean,
): SquadMemberState[] => {
  const seen = new Map<string, SeenMember>();
  for (const squad of squads) {
    for (const member of squad.members) {
      if (member.steamId === selfSteamId) continue;
      const mode = selectMemberReception(settings, squad.id, member.steamId);
      const joinedAt = joinTime(member.joinedAt);
      const facts = memberFacts(member, now);
      const known = seen.get(member.steamId);
      if (!known) {
        seen.set(member.steamId, {
          memberId: member.steamId,
          mode,
          joinedAt,
          ...facts,
        });
        continue;
      }
      if (STRICTNESS[mode] < STRICTNESS[known.mode]) known.mode = mode;
      if (PRESENCE_RANK[facts.presence] > PRESENCE_RANK[known.presence]) {
        known.presence = facts.presence;
      }
      if (facts.playingWithMe !== undefined) {
        known.playingWithMe = known.playingWithMe || facts.playingWithMe;
      }
      known.inMatchOrQueue ||= facts.inMatchOrQueue;
      known.published ??= facts.published;
      known.priorities ??= facts.priorities;
      known.joinedAt = Math.min(known.joinedAt, joinedAt);
    }
  }
  return [...seen.values()]
    .sort(
      (a, b) => a.joinedAt - b.joinedAt || a.memberId.localeCompare(b.memberId),
    )
    .map((member) => ({
      memberId: member.memberId,
      mode: member.mode,
      published: member.published,
      online: countsAsOnline(member, gameRunning, settings.onlyWhenOnline),
      priorities: member.priorities,
    }));
};

/** Members whose offers may download before the user answers them: answered in every squad they share. */
export const downloadAheadMembers = (
  squads: readonly Squad[],
  selfSteamId: string,
  settings: ReceptionSettings,
): Set<string> => {
  const answered = new Set<string>();
  const unanswered = new Set<string>();
  for (const squad of squads) {
    for (const { steamId } of squad.members) {
      if (steamId === selfSteamId) continue;
      if (selectReceptionAnswered(settings, squad.id, steamId)) {
        answered.add(steamId);
      } else {
        unanswered.add(steamId);
      }
    }
  }
  return new Set([...answered].filter((steamId) => !unanswered.has(steamId)));
};

/** Members who publish a loadout, even an empty one. */
export const publishingMembers = (
  members: readonly SquadMemberState[],
): ReadonlySet<string> =>
  new Set(
    members
      .filter((member) => member.published)
      .map((member) => member.memberId),
  );

/** Whether `offers` still list the friend's skin for the hero. */
export const offersInclude = (
  offers: readonly Offer[],
): ((skin: {
  memberId: string;
  heroKey: string;
  remoteId: string;
}) => boolean) => {
  const listed = new Set(
    offers.map(({ member, heroKey, mod }) =>
      dismissedKey(member.memberId, heroKey, mod.remoteId),
    ),
  );
  return ({ memberId, heroKey, remoteId }) =>
    listed.has(dismissedKey(memberId, heroKey, remoteId));
};

/** Dismissals whose member now publishes something else for that hero. */
export const staleDismissals = (
  dismissed: Iterable<string>,
  members: readonly SquadMemberState[],
  offers: readonly Offer[],
): string[] => {
  const publishing = publishingMembers(members);
  const offered = offersInclude(offers);
  return [...dismissed].filter((key) => {
    const skin = parseDismissedKey(key);
    return skin !== null && publishing.has(skin.memberId) && !offered(skin);
  });
};

/** The hero each friend skin is filed under; these are what the catalog must vouch for. */
export const friendSkinHeroes = (
  offers: readonly Offer[],
  records: readonly ProvenanceRecord[],
): Map<string, string> => {
  const heroes = new Map<string, string>();
  for (const record of records) {
    heroes.set(record.placedRemoteId, record.heroKey);
  }
  for (const { member, heroKey, mod } of offers) {
    if (member.mode !== "ignore") heroes.set(mod.remoteId, heroKey);
  }
  return heroes;
};

export type CatalogEntry = Pick<
  ModDto,
  "remoteId" | "name" | "hero" | "category" | "isNSFW" | "downloadable"
>;

/**
 * Verdicts from the receiver's own records, never from a friend's loadout: its
 * catalog says whether a mod is listed, downloadable and NSFW, and its library,
 * else its catalog, which hero the mod is a skin for.
 */
export const receiverVerdicts = (
  friendSkins: ReadonlyMap<string, string>,
  ownSkinIds: Iterable<string>,
  localMods: readonly HeroSelectableMod[],
  catalog: ReadonlyMap<string, CatalogEntry>,
  catalogComplete: boolean,
): Map<string, ModVerdict> => {
  const library = new Map(localMods.map((mod) => [mod.remoteId, mod]));
  const verdicts = new Map<string, ModVerdict>();
  const judge = (remoteId: string, heroKey: string | null) => {
    const local = library.get(remoteId);
    const listed = catalog.get(remoteId);
    const known = local ?? listed;
    verdicts.set(remoteId, {
      inCatalog: listed !== undefined,
      skinForHero:
        known !== undefined &&
        heroKey !== null &&
        isSkinForHero(known, heroKey),
      nsfw: listed?.isNSFW,
      policyBlocked: listed !== undefined && !listed.downloadable,
      installed: local?.status === ModStatus.Installed,
      downloaded: local !== undefined && isOnDisk(local.status),
      ...(!catalogComplete && listed === undefined && { pending: true }),
    });
  };
  for (const remoteId of ownSkinIds) judge(remoteId, null);
  for (const [remoteId, heroKey] of friendSkins) judge(remoteId, heroKey);
  return verdicts;
};

/** The files the friend picked that the catalog still has, else the only file there is; empty when that needs a choice. */
export const filesToDownload = <T extends { name: string }>(
  downloads: readonly T[],
  selectedFiles: readonly string[] = [],
): T[] => {
  const picked = downloads.filter((file) => selectedFiles.includes(file.name));
  if (picked.length > 0) return picked;
  return downloads.length === 1 ? [...downloads] : [];
};

export const activeSkinsByHero = (
  localMods: HeroSelectableMod[],
): Map<string, string[]> =>
  new Map(
    [...heroActiveSkins(localMods)].map(([heroKey, skins]) => [
      heroKey,
      skins.map((mod) => mod.remoteId),
    ]),
  );

/**
 * A mod in the middle of a change. Planning then would read a half-done change,
 * such as an update in progress, as a skin the user took off. A first download
 * has nothing installed to misread, so the other skins can still go on.
 */
export const isSettling = (
  mod: Pick<LocalMod, "status" | "installedVpks">,
): boolean =>
  mod.status === ModStatus.Installing ||
  mod.status === ModStatus.Removing ||
  (isDownloadInProgress(mod.status) && (mod.installedVpks?.length ?? 0) > 0);

type ProfileMods = {
  mods: readonly Pick<LocalMod, "remoteId" | "status">[];
};

/**
 * Records to drop without touching files: settled ones whose placed skin the
 * user turned off or deleted, released as dismissals, and ones whose profile
 * is gone.
 */
export const outdatedRecords = (
  records: readonly ProvenanceRecord[],
  profiles: Readonly<Record<string, ProfileMods | undefined>>,
) => {
  const released: ProvenanceRecord[] = [];
  const orphaned: ProvenanceRecord[] = [];
  for (const record of records) {
    const profile = profiles[record.profileId];
    if (!profile) {
      orphaned.push(record);
      continue;
    }
    if (record.state !== "settled") continue;
    const placed = profile.mods.find(
      (mod) => mod.remoteId === record.placedRemoteId,
    );
    if (!placed || placed.status === ModStatus.Downloaded) {
      released.push(record);
    }
  }
  return { released, orphaned };
};

/**
 * The friend skins a plan puts on, by remote id, with the copy their files are
 * picked by. The user's own skins, taken off or put back, keep their own pick
 * even when a friend shares the same mod.
 */
export const friendSkinsToInstall = (
  plan: ReconciliationPlan,
  records: readonly ProvenanceRecord[],
): Map<string, LoadoutMod> => {
  const own = new Set(records.flatMap((record) => record.displacedRemoteIds));
  const installs = new Map<string, LoadoutMod>();
  for (const action of plan) {
    if (action.kind === "restore") {
      for (const remoteId of [
        ...action.reinstall,
        ...action.record.displacedRemoteIds,
      ]) {
        own.add(remoteId);
      }
    }
    if (action.kind !== "install") continue;
    installs.set(action.mod.remoteId, action.mod);
    for (const remoteId of [
      ...action.uninstall,
      ...action.record.displacedRemoteIds,
    ]) {
      own.add(remoteId);
    }
  }
  for (const remoteId of own) installs.delete(remoteId);
  return installs;
};
