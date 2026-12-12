import { createLogger } from "@/lib/logger";
import { isExperimentalFeatureOn } from "@/lib/features";
import type { State } from "@/lib/store";
import { type LocalMod, ModStatus } from "@/types/mods";
import type { ModGroup, ModProfileEntry, ProfileId } from "@/types/profiles";
import { nextMatchSkinsOn } from "@/lib/next-match-skins";
import { mayTouchProfile } from "./profile-gate";
import type { ProvenanceRecord } from "./provenance";
import { dismissedKey } from "./reconcile";
import type { Offer } from "./reconcile.types";

const logger = createLogger("squad-reception");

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
  offers: readonly Offer[],
  { dismissedFriendSkins: dismissed, keepOwnSkinHeroes }: LibraryState,
): Set<string> =>
  new Set(
    offers
      .filter(
        ({ member, heroKey, mod }) =>
          member.mode !== "ignore" &&
          !keepOwnSkinHeroes.includes(heroKey) &&
          !dismissed[dismissedKey(member.memberId, heroKey, mod.remoteId)],
      )
      .map(({ mod }) => mod.remoteId),
  );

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
  offers,
  library,
  accepted,
}: {
  squadCount: number;
  offers: readonly Offer[];
  library: LibraryState;
  accepted: ReadonlySet<string>;
}): string[] => {
  if (squadCount === 0) return [];
  const offered = offeredSkins(offers, library);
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
  isExperimentalFeatureOn(state, "squads") &&
  (!gameRunning || nextMatchSkinsOn(state)) &&
  mayTouchProfile(state, profileId, launchHolds) &&
  !state.localMods.some((mod) => mod.remoteId === remoteId);

type DownloadControl = (remoteId: string) => Promise<void>;

/** Squad downloads this app paused for the game, resumed when it closes. */
const heldForGame = new Set<string>();

/** Friends' skins the launch step left downloading, which it does not mark as squad downloads. */
const leftByLaunch = new Set<string>();

export const leaveRunningForGame = (remoteIds: readonly string[]) => {
  for (const remoteId of remoteIds) leftByLaunch.add(remoteId);
};

/**
 * Pauses squad downloads still fetching when the game starts: one that ends
 * places its disabled copies in the game's addons folder. The partial file
 * stays in the app's download folder until the game closes.
 */
export const holdSquadDownloads = async (
  localMods: readonly Pick<
    LocalMod,
    "remoteId" | "status" | "downloadedForSquad"
  >[],
  pause: DownloadControl,
): Promise<void> => {
  for (const mod of localMods) {
    if (
      (mod.downloadedForSquad !== true && !leftByLaunch.has(mod.remoteId)) ||
      mod.status !== ModStatus.Downloading ||
      heldForGame.has(mod.remoteId)
    ) {
      continue;
    }
    try {
      await pause(mod.remoteId);
      heldForGame.add(mod.remoteId);
    } catch (error) {
      logger
        .withMetadata({ remoteId: mod.remoteId })
        .withError(error)
        .warn("Could not hold a squad skin download while the game runs");
    }
  }
  leftByLaunch.clear();
};

/**
 * Resumes the downloads `holdSquadDownloads` paused, and only those. One that
 * cannot resume is `failed`, so the next launch offers it again instead of
 * leaving it paused.
 */
export const releaseSquadDownloads = async (
  resume: DownloadControl,
  failed: (remoteId: string) => void,
): Promise<void> => {
  const held = [...heldForGame];
  heldForGame.clear();
  for (const remoteId of held) {
    try {
      await resume(remoteId);
    } catch (error) {
      logger
        .withMetadata({ remoteId })
        .withError(error)
        .warn("Could not resume a squad skin download after the game closed");
      failed(remoteId);
    }
  }
};
