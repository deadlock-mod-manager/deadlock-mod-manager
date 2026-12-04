import type { LoadoutMod, ModDto, Squad } from "@deadlock-mods/shared";
import { isDownloadInProgress } from "@/lib/download/status";
import { groupModsByHero, type HeroSelectableMod } from "@/lib/mods/hero-mods";
import {
  selectMemberReception,
  selectReceptionAnswered,
  type SyncServerState,
} from "@/lib/store/slices/sync-server";
import { type LocalMod, ModStatus } from "@/types/mods";
import { type MainPriorities, pruneMainPriorities } from "./main-priorities";
import { memberPresence, type Presence } from "./presence";
import type { ProvenanceRecord } from "./provenance";
import { dismissedKey } from "./reconcile";
import type {
  InstallAction,
  MemberMode,
  ModVerdict,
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
  SyncServerState,
  "memberReception" | "receptionDefault" | "askOnlySquads" | "onlyWhenOnline"
>;

type SeenMember = Omit<SquadMemberState, "online"> & {
  joinedAt: number;
  presence: Presence;
  /** Only the DMM backend says; there a friend's skins go on only while they play with the user. */
  playingWithMe: boolean | undefined;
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
): SquadMemberState[] => {
  const seen = new Map<string, SeenMember>();
  for (const squad of squads) {
    for (const member of squad.members) {
      if (member.steamId === selfSteamId) continue;
      const mode = selectMemberReception(settings, squad.id, member.steamId);
      const published = member.sharesSkins ? member.loadout : null;
      const joinedAt = joinTime(member.joinedAt);
      const presence = memberPresence(member.lastSeenAt, now);
      const priorities = memberPriorities(member);
      const known = seen.get(member.steamId);
      if (!known) {
        seen.set(member.steamId, {
          memberId: member.steamId,
          mode,
          published,
          joinedAt,
          presence,
          priorities,
          playingWithMe: member.playingWithMe,
        });
        continue;
      }
      if (STRICTNESS[mode] < STRICTNESS[known.mode]) known.mode = mode;
      if (PRESENCE_RANK[presence] > PRESENCE_RANK[known.presence]) {
        known.presence = presence;
      }
      if (member.playingWithMe !== undefined) {
        known.playingWithMe = known.playingWithMe || member.playingWithMe;
      }
      known.published ??= published;
      known.priorities ??= priorities;
      known.joinedAt = Math.min(known.joinedAt, joinedAt);
    }
  }
  return [...seen.values()]
    .sort(
      (a, b) => a.joinedAt - b.joinedAt || a.memberId.localeCompare(b.memberId),
    )
    .map(
      ({ memberId, mode, published, presence, priorities, playingWithMe }) => ({
        memberId,
        mode,
        published,
        online:
          playingWithMe !== false &&
          (!settings.onlyWhenOnline || presence !== "offline"),
        priorities,
      }),
    );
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

export type PublishedOffers = {
  /** Members who publish a loadout. */
  publishing: ReadonlySet<string>;
  /** Every skin they list, by `dismissedKey`. */
  offered: ReadonlySet<string>;
};

export const publishedOffers = (
  members: readonly SquadMemberState[],
): PublishedOffers => {
  const publishing = new Set<string>();
  const offered = new Set<string>();
  for (const member of members) {
    if (!member.published) continue;
    publishing.add(member.memberId);
    for (const hero of member.published.loadout.heroes) {
      for (const mod of hero.mods) {
        offered.add(dismissedKey(member.memberId, hero.heroKey, mod.remoteId));
      }
    }
  }
  return { publishing, offered };
};

/** Dismissals whose member now publishes something else for that hero. */
export const staleDismissals = (
  dismissed: Iterable<string>,
  members: readonly SquadMemberState[],
): string[] => {
  const { publishing, offered } = publishedOffers(members);
  return [...dismissed].filter(
    (key) =>
      !offered.has(key) &&
      [...publishing].some((memberId) => key.startsWith(`${memberId}:`)),
  );
};

/** The hero each friend skin is filed under; these are what the catalog must vouch for. */
export const friendSkinHeroes = (
  members: readonly SquadMemberState[],
  records: readonly ProvenanceRecord[],
): Map<string, string> => {
  const heroes = new Map<string, string>();
  for (const record of records) {
    heroes.set(record.placedRemoteId, record.heroKey);
  }
  for (const member of members) {
    if (member.mode === "ignore") continue;
    for (const hero of member.published?.loadout.heroes ?? []) {
      for (const mod of hero.mods) {
        if (mod.submissionType !== "sound") {
          heroes.set(mod.remoteId, hero.heroKey);
        }
      }
    }
  }
  return heroes;
};

const DOWNLOADED_STATUSES: ReadonlySet<ModStatus> = new Set([
  ModStatus.Downloaded,
  ModStatus.Installed,
  ModStatus.FailedToInstall,
]);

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
      downloaded: local !== undefined && DOWNLOADED_STATUSES.has(local.status),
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
    [
      ...groupModsByHero(localMods, {
        includeExtras: false,
        hidden: new Set(),
      }),
    ].map(([heroKey, group]) => [
      heroKey,
      group.activeSkins.map((mod) => mod.remoteId),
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
    if (record.swapPending) continue;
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
  const installs: InstallAction[] = [];
  for (const action of plan) {
    if (action.kind === "restore") {
      for (const remoteId of [
        ...action.reinstall,
        ...action.record.displacedRemoteIds,
      ]) {
        own.add(remoteId);
      }
    }
    const install =
      action.kind === "propose"
        ? action.install
        : action.kind === "install"
          ? action
          : null;
    if (install) installs.push(install);
  }
  for (const { uninstall, record } of installs) {
    for (const remoteId of [...uninstall, ...record.displacedRemoteIds]) {
      own.add(remoteId);
    }
  }
  return new Map(
    installs
      .filter(({ mod }) => !own.has(mod.remoteId))
      .map(({ mod }) => [mod.remoteId, mod]),
  );
};
