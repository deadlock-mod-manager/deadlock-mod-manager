import type { State } from "@/lib/store";
import { type LocalMod, ModStatus } from "@/types/mods";
import type { ModGroup, ModProfileEntry, ProfileId } from "@/types/profiles";
import { nextMatchSkinsOn } from "./active-sync-server";
import type { ProvenanceRecord } from "./provenance";
import { dismissedKey } from "./reconcile";
import type { SquadMemberState } from "./reconcile.types";

type LibraryState = {
  activeProfileId: ProfileId;
  localMods: readonly Pick<
    LocalMod,
    "remoteId" | "status" | "downloadedForSquad"
  >[];
  profiles: Readonly<
    Record<
      ProfileId,
      {
        mods: readonly Pick<LocalMod, "remoteId">[];
        modGroups?: readonly Pick<ModGroup, "modIds">[];
        enabledMods: Readonly<
          Record<string, Pick<ModProfileEntry, "remoteId" | "enabled">>
        >;
      }
    >
  >;
  friendSkinRecords: readonly Pick<ProvenanceRecord, "placedRemoteId">[];
  dismissedFriendSkins: Readonly<Record<string, true>>;
  favorites: readonly string[];
  randomizerSkins: Readonly<Record<string, true>>;
  keepOwnSkinHeroes: readonly string[];
};

/** Skins a friend still lists that the user neither ignores, dismissed nor keeps off the hero; an offline friend's count. */
const offeredSkins = (
  members: readonly SquadMemberState[],
  { dismissedFriendSkins: dismissed, keepOwnSkinHeroes }: LibraryState,
): Set<string> => {
  const offered = new Set<string>();
  for (const member of members) {
    if (member.mode === "ignore") continue;
    for (const hero of member.published?.loadout.heroes ?? []) {
      if (keepOwnSkinHeroes.includes(hero.heroKey)) continue;
      for (const { remoteId } of hero.mods) {
        if (!dismissed[dismissedKey(member.memberId, hero.heroKey, remoteId)]) {
          offered.add(remoteId);
        }
      }
    }
  }
  return offered;
};

/** Anything the user did with a mod, in any profile, keeps it. */
const touchedByUser = (
  library: LibraryState,
  accepted: ReadonlySet<string>,
): Set<string> => {
  const kept = new Set([
    ...accepted,
    ...library.friendSkinRecords.map((record) => record.placedRemoteId),
    ...library.favorites,
    ...Object.keys(library.randomizerSkins),
  ]);
  for (const [id, profile] of Object.entries(library.profiles)) {
    // Every profile shares the library folder a purge deletes.
    if (id !== library.activeProfileId) {
      for (const mod of profile.mods) kept.add(mod.remoteId);
    }
    for (const group of profile.modGroups ?? []) {
      for (const modId of group.modIds) kept.add(modId);
    }
    for (const entry of Object.values(profile.enabledMods)) {
      if (entry.enabled) kept.add(entry.remoteId);
    }
  }
  return kept;
};

/**
 * Squad downloads the user never touched that no friend offers any more:
 * dismissed, ignored, kept off the hero, withdrawn or replaced by another pick. An account in no
 * squad removes nothing, as just after a server switch.
 */
export const unusedSquadDownloads = ({
  squadCount,
  members,
  library,
  accepted,
}: {
  squadCount: number;
  members: readonly SquadMemberState[];
  library: LibraryState;
  accepted: ReadonlySet<string>;
}): string[] => {
  if (squadCount === 0) return [];
  const offered = offeredSkins(members, library);
  const kept = touchedByUser(library, accepted);
  return library.localMods
    .filter(
      (mod) =>
        mod.downloadedForSquad === true &&
        mod.status === ModStatus.Downloaded &&
        !offered.has(mod.remoteId) &&
        !kept.has(mod.remoteId),
    )
    .map((mod) => mod.remoteId);
};

/** A download or removal goes to the profile it was planned for, and never while a launch waits. */
export const mayQueueSquadDownload = (
  state: Pick<State, "activeProfileId" | "isSwitching" | "bisectSession">,
  profileId: ProfileId,
  launchHolds: boolean,
): boolean =>
  !launchHolds &&
  state.activeProfileId === profileId &&
  !state.isSwitching &&
  state.bisectSession === null;

/**
 * A download only adds disabled copies the game never loads, but it stays for
 * the game's close unless the next-match option can show it before then. A
 * mod added to the library meanwhile, even as a placeholder, is never marked
 * as a squad download.
 */
export const mayStartSquadDownload = (
  state: Pick<
    State,
    | "activeProfileId"
    | "isSwitching"
    | "bisectSession"
    | "hotSwapEnabled"
    | "experimentalFeatures"
  > & {
    localMods: readonly Pick<LocalMod, "remoteId">[];
  },
  profileId: ProfileId,
  launchHolds: boolean,
  remoteId: string,
  gameRunning: boolean,
): boolean =>
  (!gameRunning || nextMatchSkinsOn(state)) &&
  mayQueueSquadDownload(state, profileId, launchHolds) &&
  !state.localMods.some((mod) => mod.remoteId === remoteId);
