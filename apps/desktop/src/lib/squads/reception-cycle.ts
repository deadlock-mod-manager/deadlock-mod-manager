import {
  ForbiddenError,
  UnauthorizedError,
} from "@deadlock-mods/common/client-errors";
import type { LoadoutMod, ModDto, Squad } from "@deadlock-mods/shared";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { invoke } from "@tauri-apps/api/core";
import { queueModDownload } from "@/hooks/use-download";
import {
  dependentsOf,
  type SwapAnalytics,
  type SwapProfile,
  silentFileTreeOrDisabled,
  type useUnattendedModSwap,
} from "@/hooks/use-unattended-mod-swap";
import { queryClient } from "@/lib/client";
import {
  CATALOG_QUERY_DEFAULTS,
  getGameBananaCatalogDownloads,
  inspectGameBananaCatalog,
  queryGameBananaCatalog,
} from "@/lib/gamebanana-catalog";
import i18n from "@/lib/i18n";
import { launchHoldsReception, useLaunchProgress } from "@/lib/launch-progress";
import { createLogger } from "@/lib/logger";
import { readModFileTree } from "@/lib/mods/read-mod-file-tree";
import { type State, usePersistedStore } from "@/lib/store";
import { selectAllowNsfwFromSquads } from "@/lib/store/slices/sync-server";
import { confirmPendingWrites, storageReady } from "@/lib/store/storage";
import { syncLoginStatusKey } from "@/lib/sync/sync-client";
import { squadsBackend } from "@/lib/sync/squads-backends";
import { getProfileVpkSnapshot, isGameRunning } from "@/lib/tauri-commands";
import {
  type LocalMod,
  type ModDownloadItem,
  type ModFileTree,
  ModStatus,
} from "@/types/mods";
import type { ProfileId } from "@/types/profiles";
import {
  type ExecutionResult,
  type ExecutorDeps,
  executePlan,
  type Readiness,
} from "./execute-plan";
import { activeSyncServerUrl, nextMatchSkinsOn } from "./active-sync-server";
import { hotSwapSkins } from "./hot-swap-skins";
import {
  NO_FRIEND_SKINS,
  type NextMatchSkins,
  removeNextMatchSkins,
  updateNextMatch,
} from "./hot-swap";
import { cleanUpSquadsHud } from "./squads-hud-library";
import {
  awaitsDownload,
  offeredAtLaunch,
  skinsAwaitingDownload,
} from "./launch-missing-skins";
import {
  announceProposal,
  awaitsSharedFileChoice,
  changingFiles,
  clearFileChoice,
  isProposalAccepted,
  markNeedsFileChoice,
  markNeedsVariantChoice,
  type MissingSquadSkin,
  type ReceptionTrigger,
  receptionSession,
  reportLaunchMissing,
  requestReception,
  retrySharedFileChoices,
  type SquadProposal,
  settleKeptHeroProposals,
  settleProposal,
  settleWithdrawnProposals,
  undownloadedReadiness,
  showProposalToast,
  useNeedsFileChoice,
  useSquadProposals,
} from "./reception";
import {
  activeSkinsByHero,
  downloadAheadMembers,
  filesToDownload,
  friendSkinHeroes,
  friendSkinsToInstall,
  isSettling,
  outdatedRecords,
  publishedOffers,
  receiverVerdicts,
  squadMembers,
  staleDismissals,
} from "./reception-input";
import { hasSquadWork, sameRecord } from "./provenance";
import {
  dismissedKey,
  parseDismissedKey,
  planReconciliation,
} from "./reconcile";
import type {
  InstallAction,
  ProposeAction,
  ReconciliationPlan,
  SkipAction,
  SquadMemberState,
} from "./reconcile.types";
import { memberLabel } from "./member-label";
import { applyOwnSkinPicks, releaseHeldOffers } from "./own-skin-picks";
import { useSquadActivity } from "./squad-activity";
import {
  mayQueueSquadDownload,
  mayStartSquadDownload,
  unusedSquadDownloads,
} from "./squad-downloads";
import { listSquads } from "./squads-api";
import { SQUADS_POLL_INTERVAL_MS, squadsKey } from "./use-squads";

const logger = createLogger("squad-reception");

const CATALOG_CHUNK = 500;
const MAX_PASSES = 2;
const SWAP_ANALYTICS: SwapAnalytics = {
  analyticsEntryPoint: "other",
  analyticsOperationKind: "enable",
};
const WAITING_STATUSES: ReadonlySet<ModStatus> = new Set([
  ModStatus.Downloading,
  ModStatus.Extracting,
  ModStatus.Paused,
  ModStatus.Installing,
  ModStatus.Removing,
]);

type Swap = ReturnType<typeof useUnattendedModSwap>;
type SignedInSquads = { steamId: string; squads: Squad[] };

/** Null when the server says the user is signed out or not let in; throws when it cannot say. */
const fetchSquads = async (origin: string): Promise<SignedInSquads | null> => {
  const status = await queryClient.fetchQuery({
    queryKey: syncLoginStatusKey(origin),
    queryFn: () => squadsBackend.loginStatus(origin),
    staleTime: SQUADS_POLL_INTERVAL_MS,
    meta: { skipGlobalErrorHandler: true },
  });
  if (!status.signedIn || status.steamId === null) return null;
  try {
    const squads = await queryClient.fetchQuery({
      queryKey: squadsKey(origin),
      queryFn: () => listSquads(origin),
      staleTime: SQUADS_POLL_INTERVAL_MS,
      meta: { skipGlobalErrorHandler: true },
    });
    return { steamId: status.steamId, squads };
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return null;
    }
    throw error;
  }
};

/**
 * Null until the catalog has finished a full crawl: before that a missing mod
 * proves nothing, and planning would take every friend skin back off.
 */
const lookUpCatalog = async (
  remoteIds: readonly string[],
): Promise<Map<string, ModDto> | null> => {
  const status = await inspectGameBananaCatalog();
  if (!status.available || status.lastFullSyncAt === null) return null;
  const found = new Map<string, ModDto>();
  // The favorites filter takes slugs; an empty one would match everything.
  for (let start = 0; start < remoteIds.length; start += CATALOG_CHUNK) {
    const page = await queryGameBananaCatalog({
      ...CATALOG_QUERY_DEFAULTS,
      favorites: remoteIds.slice(start, start + CATALOG_CHUNK),
    });
    for (const mod of page.items) found.set(mod.remoteId, mod);
  }
  return found;
};

const isBlocked = (state: State, trigger: ReceptionTrigger): boolean =>
  state.bisectSession !== null ||
  state.isSwitching ||
  (trigger !== "launch" && launchHoldsReception(useLaunchProgress.getState()));

/** Every uninstall and delete funnels into the store, so its state is where user overrides show. */
const releaseOutdatedRecords = (state: State) => {
  const { released, orphaned } = outdatedRecords(state.friendSkinRecords, {
    ...state.profiles,
    [state.activeProfileId]: { mods: state.localMods },
  });
  for (const record of released) {
    state.dropFriendSkinRecord(record);
    state.dismissFriendSkin(
      dismissedKey(record.memberId, record.heroKey, record.placedRemoteId),
    );
    settleProposal({ ...record, remoteId: record.placedRemoteId });
  }
  for (const record of orphaned) state.dropFriendSkinRecord(record);
};

type CycleContext = {
  trigger: ReceptionTrigger;
  signal: AbortSignal | undefined;
  swap: Swap;
  profile: SwapProfile;
  catalog: ReadonlyMap<string, ModDto>;
  memberNames: ReadonlyMap<string, string>;
  /** Members whose offers may download before an answer. */
  downloadAhead: ReadonlySet<string>;
  proposals: SquadProposal[];
  plan: ReconciliationPlan;
  gameRunning: boolean;
};

/**
 * How a friend's skin is queued: marked, so an offer nobody accepts can be
 * taken back out. One that lands while the game runs can still show from a
 * later match, so reception plans again once it is on disk: the store's own
 * trigger skips changes made during a cycle.
 */
export const squadDownloadOptions = (
  allFiles: ModDownloadItem[],
  profileFolder: string | null,
  gameRunning: boolean,
): Parameters<typeof queueModDownload>[2] => ({
  allFiles,
  profileFolder,
  analyticsEntryPoint: "other",
  forSquad: true,
  ...(gameRunning && { onComplete: () => void requestReception("change") }),
});

const findMod = (remoteId: string): LocalMod | undefined =>
  usePersistedStore
    .getState()
    .localMods.find((mod) => mod.remoteId === remoteId);

const readSnapshot = (folder: string | null) =>
  getProfileVpkSnapshot(folder).catch((error) => {
    logger
      .withMetadata({ profileFolder: folder })
      .withError(error)
      .warn("Picking squad skin files without the profile manifest");
    return undefined;
  });

const executorDeps = (context: CycleContext): ExecutorDeps => {
  const { trigger, signal, swap, profile, catalog, plan, gameRunning } =
    context;
  const memberName = (memberId: string) =>
    context.memberNames.get(memberId) ?? memberId;
  const recordActivity = useSquadActivity.getState().record;
  const restores = plan.flatMap((action) =>
    action.kind === "restore" ? [action.record] : [],
  );
  const installs = new Map<string, InstallAction>(
    plan.flatMap((action) => {
      const install =
        action.kind === "propose"
          ? action.install
          : action.kind === "install"
            ? action
            : null;
      return install
        ? [
            [
              dismissedKey(
                install.record.memberId,
                install.record.heroKey,
                install.mod.remoteId,
              ),
              install,
            ],
          ]
        : [];
    }),
  );
  const sharedMods = new Map(
    [...installs.values()].map(({ mod }) => [mod.remoteId, mod]),
  );
  const friendSkins = friendSkinsToInstall(
    plan,
    usePersistedStore
      .getState()
      .friendSkinRecords.filter((record) => record.profileId === profile.id),
  );
  let snapshot: ReturnType<typeof readSnapshot> | undefined;
  const trees = new Map<string, ModFileTree | null>();
  // Read once the first time, with the user's own skins still installed, so
  // their file choice can be reused when they go back on.
  const installTree = async (mod: LocalMod) => {
    if (!trees.has(mod.remoteId)) {
      snapshot ??= readSnapshot(profile.folder);
      const friend = friendSkins.get(mod.remoteId);
      trees.set(
        mod.remoteId,
        mod.usesCriticalPaths
          ? null
          : await silentFileTreeOrDisabled(
              mod,
              await snapshot,
              friend && {
                selectedFiles: friend.selectedFiles,
                selectedVpks: friend.selectedVpks,
                chosen: receptionSession.chosen.get(mod.remoteId),
              },
            ).catch(() => null),
      );
    }
    return trees.get(mod.remoteId) ?? null;
  };
  /** A friend's skin left off for want of a VPK pick is offered on the friend's row. */
  const offerVariantChoice = async (mod: LocalMod, picked: boolean) => {
    const friend = friendSkins.get(mod.remoteId);
    if (!friend || mod.usesCriticalPaths) return;
    if (picked) {
      if (
        useNeedsFileChoice.getState().mods.get(mod.remoteId)?.kind === "variant"
      ) {
        clearFileChoice(mod.remoteId);
      }
      return;
    }
    const tree =
      mod.installedFileTree ?? (await readModFileTree(mod).catch(() => null));
    if (tree && tree.files.length > 0) {
      markNeedsVariantChoice(mod.remoteId, mod.name, tree, friend);
    }
  };
  const readinessOf = async (remoteId: string): Promise<Readiness> => {
    const mod = findMod(remoteId);
    if (!mod) return undownloadedReadiness(sharedMods.get(remoteId));
    if (mod.status === ModStatus.Installed) return "ready";
    if (WAITING_STATUSES.has(mod.status) || awaitsDownload(mod.status)) {
      return "notYet";
    }
    if (
      mod.status !== ModStatus.Downloaded &&
      mod.status !== ModStatus.FailedToInstall
    ) {
      return "never";
    }
    const picked = (await installTree(mod)) !== null;
    await offerVariantChoice(mod, picked);
    return picked ? "ready" : "never";
  };

  const download = async (mod: LoadoutMod) => {
    const listed = catalog.get(mod.remoteId);
    if (!listed || findMod(mod.remoteId) || awaitsSharedFileChoice(mod)) {
      return;
    }
    try {
      const { downloads } = await getGameBananaCatalogDownloads(mod.remoteId);
      const files = filesToDownload(downloads, mod.selectedFiles);
      if (files.length === 0) {
        markNeedsFileChoice(mod.remoteId, listed.name, mod.selectedFiles);
        return;
      }
      clearFileChoice(mod.remoteId);
      // A launch may have begun, the game started, the profile changed or the mod been added while the files were listed.
      const running = await isGameRunning().catch(() => true);
      if (
        !mayStartSquadDownload(
          usePersistedStore.getState(),
          profile.id,
          launchHoldsReception(useLaunchProgress.getState()),
          mod.remoteId,
          running,
        )
      ) {
        return;
      }
      queueModDownload(
        listed,
        files,
        squadDownloadOptions(downloads, profile.folder, running),
      );
    } catch (error) {
      logger
        .withMetadata({ remoteId: mod.remoteId })
        .withError(error)
        .warn("Could not start a squad skin download");
    }
  };

  const onPlanProfile = () => {
    const state = usePersistedStore.getState();
    return (
      state.activeProfileId === profile.id &&
      !state.isSwitching &&
      state.bisectSession === null
    );
  };

  const isAccepted = (key: string) =>
    isProposalAccepted(useSquadProposals.getState().accepted, {
      profileId: profile.id,
      key,
    });

  const notifyProposal = (action: ProposeAction) => {
    const { mod, record } = action.install;
    const proposal: SquadProposal = {
      key: action.key,
      profileId: profile.id,
      memberId: record.memberId,
      memberName: memberName(record.memberId),
      heroKey: record.heroKey,
      remoteId: mod.remoteId,
      modName: catalog.get(mod.remoteId)?.name ?? mod.remoteId,
      replacesOwnSkin: action.replacesOwnSkin,
    };
    context.proposals.push(proposal);
    recordActivity({
      kind: "proposed",
      heroKey: record.heroKey,
      memberName: proposal.memberName,
      key: `proposed:${action.key}`,
    });
    // A launch is no time for a question; the next cycle asks.
    if (
      trigger === "launch" ||
      isAccepted(action.key) ||
      !announceProposal(proposal)
    ) {
      return;
    }
    showProposalToast(proposal);
  };

  const notifySkip = (action: SkipAction) => {
    if (receptionSession.shown.has(action.key)) return;
    receptionSession.shown.add(action.key);
    recordActivity({
      kind: "skipped",
      heroKey: action.heroKey,
      memberName: memberName(action.memberId),
      reason: action.reason,
      key: `skipped:${action.key}`,
    });
    logger
      .withMetadata({
        heroKey: action.heroKey,
        remoteId: action.remoteId,
        reason: action.reason,
      })
      .info("Left a squad skin off");
  };

  return {
    stopped: () => signal?.aborted === true,
    canChangeFiles: async () => {
      const state = usePersistedStore.getState();
      return (
        state.activeProfileId === profile.id &&
        !isBlocked(state, trigger) &&
        !(await isGameRunning().catch(() => true))
      );
    },
    isInstalled: (remoteId) =>
      findMod(remoteId)?.status === ModStatus.Installed,
    readiness: async (remoteId, takesOff) => {
      const readiness = await readinessOf(remoteId);
      if (readiness !== "ready" || takesOff.length === 0) return readiness;
      const { localMods } = usePersistedStore.getState();
      const ownSkins = localMods.filter(
        (mod) =>
          takesOff.includes(mod.remoteId) && mod.status === ModStatus.Installed,
      );
      if (dependentsOf(ownSkins, localMods).length > 0) return "never";
      // The user's own skin must be able to come back without asking.
      for (const mod of ownSkins) {
        if (!(await installTree(mod))) return "never";
      }
      return "ready";
    },
    uninstall: async (remoteId) => {
      const mod = findMod(remoteId);
      return mod ? swap.uninstallMod(mod, profile) : false;
    },
    install: async (remoteId) => {
      const mod = findMod(remoteId);
      const tree = mod ? await installTree(mod) : null;
      // An install goes into whichever profile is active.
      return mod && tree && onPlanProfile()
        ? swap.installMod(mod, tree, SWAP_ANALYTICS, profile)
        : false;
    },
    ownSkinStuckOff: (remoteId) => {
      const key = `stuckOff:${profile.id}:${remoteId}`;
      if (receptionSession.shown.has(key)) return;
      receptionSession.shown.add(key);
      logger
        .withMetadata({ remoteId })
        .warn("The user's own skin cannot go back on unattended");
      toast.warning(
        i18n.t("squads.reception.ownSkinStuckOff", {
          mod: findMod(remoteId)?.name ?? remoteId,
        }),
      );
    },
    fileUnit: changingFiles,
    // Files downloaded while the game runs wait for its close, unless the next match can show them.
    download:
      trigger === "launch" ||
      (gameRunning && !nextMatchSkinsOn(usePersistedStore.getState()))
        ? null
        : download,
    downloadAhead: (memberId) =>
      usePersistedStore.getState().downloadInBackground &&
      context.downloadAhead.has(memberId),
    saveRecord: (record) => {
      usePersistedStore.getState().saveFriendSkinRecord(record);
      if (!record.swapPending) {
        recordActivity({
          kind: "placed",
          heroKey: record.heroKey,
          memberName: memberName(record.memberId),
        });
      }
    },
    dropRecord: (record) => {
      usePersistedStore.getState().dropFriendSkinRecord(record);
      if (restores.some((restored) => sameRecord(restored, record))) {
        recordActivity({ kind: "restored", heroKey: record.heroKey });
      }
    },
    persist: confirmPendingWrites,
    dismiss: (key) => {
      usePersistedStore.getState().dismissFriendSkin(key);
      const skin = parseDismissedKey(key);
      if (skin) settleProposal({ ...skin, profileId: profile.id });
    },
    fail: (key) => {
      receptionSession.failed.add(key);
      const install = installs.get(key);
      if (install) {
        recordActivity({
          kind: "failed",
          heroKey: install.record.heroKey,
          memberName: memberName(install.record.memberId),
        });
      }
    },
    forgetAnswer: (record) =>
      settleProposal({ ...record, remoteId: record.placedRemoteId }),
    isAccepted,
    notify: (action) =>
      action.kind === "propose" ? notifyProposal(action) : notifySkip(action),
  };
};

const recordDeferred = ({ plan, memberNames }: CycleContext) => {
  for (const action of plan) {
    if (action.kind !== "defer") continue;
    const { record } = action.action;
    useSquadActivity.getState().record({
      kind: "deferred",
      heroKey: record.heroKey,
      memberName: memberNames.get(record.memberId) ?? record.memberId,
      key: `deferred:${record.profileId}:${record.heroKey}:${record.memberId}:${action.action.kind}`,
    });
  }
};

/** What the launch would put on but has to leave for a later cycle to download. */
const missingAtLaunch = ({
  plan,
  catalog,
  memberNames,
}: CycleContext): MissingSquadSkin[] =>
  skinsAwaitingDownload(plan).flatMap(({ memberId, heroKey, mod }) => {
    const listed = catalog.get(mod.remoteId);
    if (
      !listed ||
      awaitsSharedFileChoice(mod) ||
      !offeredAtLaunch(findMod(mod.remoteId)?.status)
    ) {
      return [];
    }
    return [
      {
        memberId,
        memberName: memberNames.get(memberId) ?? memberId,
        heroKey,
        mod,
        listed,
      },
    ];
  });

/** Takes squad downloads no friend offers any more back out of the library. */
const removeUnusedSquadDownloads = async (
  squadCount: number,
  members: readonly SquadMemberState[],
  profileId: ProfileId,
): Promise<void> => {
  const { proposals, accepted } = useSquadProposals.getState();
  const unused = unusedSquadDownloads({
    squadCount,
    members,
    library: usePersistedStore.getState(),
    accepted: new Set(
      proposals
        .filter((proposal) => isProposalAccepted(accepted, proposal))
        .map((proposal) => proposal.remoteId),
    ),
  });
  for (const remoteId of unused) {
    const current = usePersistedStore.getState();
    if (
      !mayQueueSquadDownload(
        current,
        profileId,
        launchHoldsReception(useLaunchProgress.getState()),
      )
    ) {
      return;
    }
    const mod = findMod(remoteId);
    if (
      mod?.downloadedForSquad !== true ||
      mod.status !== ModStatus.Downloaded
    ) {
      continue;
    }
    // Removing keeps an install or a download from starting on it during the purge.
    current.setModStatus(remoteId, ModStatus.Removing);
    try {
      // Unasked work opens no dialog: the backend's game guard refuses while the game runs.
      await invoke("purge_mod", {
        modId: remoteId,
        vpks: [],
        profileFolder: current.getActiveProfile()?.folderName ?? null,
      });
      current.removeMod(remoteId);
      logger
        .withMetadata({ remoteId })
        .info("Removed an unused squad skin download");
    } catch (error) {
      current.setModStatus(remoteId, ModStatus.Downloaded);
      logger
        .withMetadata({ remoteId })
        .withError(error)
        .warn("Could not remove an unused squad skin download");
    }
  }
};

/** Set by a cycle that could tell which friend skins the next match should show. */
type NextMatch = { skins: NextMatchSkins | null };

/** One plan and its execution; null when nothing may be planned now. */
const planAndApply = async (
  trigger: ReceptionTrigger,
  signal: AbortSignal | undefined,
  swap: Swap,
  nextMatch: NextMatch,
): Promise<ExecutionResult | null> => {
  const before = usePersistedStore.getState();
  if (isBlocked(before, trigger)) return null;
  releaseOutdatedRecords(before);
  const { friendSkinRecords } = usePersistedStore.getState();
  // With the Squads switch off, only taking friends' skins back off is left.
  const origin = activeSyncServerUrl(before);
  if (!hasSquadWork(origin, friendSkinRecords)) {
    nextMatch.skins = NO_FRIEND_SKINS;
    // Without a squad no offer waits, and none should be dismissed later.
    releaseHeldOffers([]);
    if (useSquadProposals.getState().proposals.length > 0) {
      useSquadProposals.getState().setProposals([]);
    }
    return null;
  }
  if (before.localMods.some(isSettling)) return null;

  const profileId: ProfileId = before.activeProfileId;
  // Missing data must stop the cycle: planning without it restores everything.
  const signedIn = origin === null ? null : await fetchSquads(origin);
  const records = usePersistedStore
    .getState()
    .friendSkinRecords.filter((record) => record.profileId === profileId);
  if (signedIn === null) {
    useSquadProposals.getState().setProposals([]);
    if (records.length === 0) {
      nextMatch.skins = NO_FRIEND_SKINS;
      return null;
    }
  }
  const members = signedIn
    ? squadMembers(
        signedIn.squads,
        signedIn.steamId,
        usePersistedStore.getState(),
        Date.now(),
      )
    : [];
  if (signedIn) {
    const stale = staleDismissals(
      Object.keys(usePersistedStore.getState().dismissedFriendSkins),
      members,
    );
    if (stale.length > 0) {
      usePersistedStore.getState().forgetFriendSkinDismissals(stale);
    }
    releaseHeldOffers(members);
    settleWithdrawnProposals(publishedOffers(members));
    settleKeptHeroProposals(
      new Set(usePersistedStore.getState().keepOwnSkinHeroes),
    );
    retrySharedFileChoices(
      members,
      new Set(
        usePersistedStore.getState().localMods.map((mod) => mod.remoteId),
      ),
    );
  }
  const friendSkins = friendSkinHeroes(members, records);
  const catalog =
    members.length > 0
      ? await lookUpCatalog([...friendSkins.keys()])
      : new Map<string, ModDto>();
  if (catalog === null) return null;
  const gameRunning = await isGameRunning().catch(() => true);
  if (signedIn && trigger !== "launch" && !gameRunning) {
    await removeUnusedSquadDownloads(
      signedIn.squads.length,
      members,
      profileId,
    );
  }

  const state = usePersistedStore.getState();
  if (state.activeProfileId !== profileId || isBlocked(state, trigger)) {
    return null;
  }
  const plan = planReconciliation({
    profileId,
    members,
    activeSkins: activeSkinsByHero(state.localMods),
    records: state.friendSkinRecords,
    verdicts: receiverVerdicts(
      friendSkins,
      records.flatMap((record) => record.displacedRemoteIds),
      state.localMods,
      catalog,
    ),
    allowNsfw: selectAllowNsfwFromSquads(state),
    gameRunning,
    launching: trigger === "launch",
    keepOwnSkinHeroes: new Set(state.keepOwnSkinHeroes),
    // Planned unreported every time, so the panel always lists open proposals.
    reportedKeys: new Set(),
    dismissed: new Set([
      ...Object.keys(state.dismissedFriendSkins),
      ...receptionSession.failed,
    ]),
  });
  const memberNames = new Map(
    signedIn?.squads.flatMap((squad) =>
      squad.members.map((member) => [member.steamId, memberLabel(member)]),
    ),
  );
  const profileFolder = state.getActiveProfile()?.folderName ?? null;
  nextMatch.skins = {
    skins: hotSwapSkins(
      plan,
      (key) =>
        isProposalAccepted(useSquadProposals.getState().accepted, {
          profileId,
          key,
        }),
      state.localMods,
    ),
    memberNames,
    profileFolder,
  };
  if (plan.length === 0) {
    if (signedIn) useSquadProposals.getState().setProposals([]);
    return null;
  }

  const context: CycleContext = {
    trigger,
    signal,
    swap,
    profile: { id: profileId, folder: profileFolder },
    catalog,
    memberNames,
    downloadAhead: signedIn
      ? downloadAheadMembers(signedIn.squads, signedIn.steamId, state)
      : new Set(),
    proposals: [],
    plan,
    gameRunning,
  };
  recordDeferred(context);
  if (trigger === "launch") reportLaunchMissing(missingAtLaunch(context));
  const result = await executePlan(plan, executorDeps(context));
  if (signedIn) useSquadProposals.getState().setProposals(context.proposals);
  return result;
};

/**
 * Brings the active profile to the squad's skins: restores what friends no
 * longer share, applies auto members' skins, and asks about ask members'.
 * Receiving needs only a signed-in server; sharing one's own skins is separate.
 */
export const receptionCycle = async (
  trigger: ReceptionTrigger,
  signal: AbortSignal | undefined,
  swap: Swap,
): Promise<void> => {
  if (!(await storageReady()).ok) return;
  await cleanUpSquadsHud();
  // The next-match skins go before the installs that waited for the game to
  // close; the skins picked in game go on before friends' skins are planned.
  if (!(await isGameRunning().catch(() => true))) {
    if (!(await removeNextMatchSkins())) return;
    await applyOwnSkinPicks(
      swap,
      () => !isBlocked(usePersistedStore.getState(), trigger),
    );
  }
  const nextMatch: NextMatch = { skins: null };
  try {
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      nextMatch.skins = null;
      const result = await planAndApply(trigger, signal, swap, nextMatch);
      if (!result?.failed) break;
    }
  } finally {
    // Also after a failed cycle, so the option turned off still takes the skins out.
    if (trigger !== "launch") {
      await updateNextMatch(
        await isGameRunning().catch(() => false),
        nextMatchSkinsOn(usePersistedStore.getState()),
        nextMatch.skins,
        isBlocked(usePersistedStore.getState(), trigger),
      );
    }
  }
};
