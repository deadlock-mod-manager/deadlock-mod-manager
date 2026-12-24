import {
  ForbiddenError,
  UnauthorizedError,
} from "@deadlock-mods/common/client-errors";
import type { LoadoutMod, ModDto, Squad } from "@deadlock-mods/shared";
import { invoke } from "@tauri-apps/api/core";
import { queueModDownload } from "@/hooks/use-download";
import type {
  SwapAnalytics,
  SwapProfile,
  useUnattendedModSwap,
} from "@/hooks/use-unattended-mod-swap";
import { queryClient } from "@/lib/client";
import { awaitsDownload, isModBusy, isOnDisk } from "@/lib/download/status";
import {
  CATALOG_QUERY_DEFAULTS,
  getGameBananaCatalogDownloads,
  inspectGameBananaCatalog,
  queryGameBananaCatalog,
} from "@/lib/gamebanana-catalog";
import i18n from "@/lib/i18n";
import { launchHoldsReception, useLaunchProgress } from "@/lib/launch-progress";
import { createLogger } from "@/lib/logger";
import { REFETCH_INTERVAL_SQUADS } from "@/lib/query-constants";
import { modStateToastId } from "@/lib/mods/mod-state-toast-id";
import { dependentsOf } from "@/lib/mods/silent-file-tree";
import { readModFileTree } from "@/lib/mods/read-mod-file-tree";
import { type State, usePersistedStore } from "@/lib/store";
import { selectAllowNsfwFromSquads } from "@/lib/store/slices/squads";
import { flushPendingWrites, storageReady } from "@/lib/store/storage";
import { syncLoginStatusQuery } from "@/lib/sync/use-sync-auth";
import { isGameRunning } from "@/lib/tauri-commands";
import {
  type LocalMod,
  type ModDownloadItem,
  type ModFileTree,
  ModStatus,
} from "@/types/mods";
import type { ProfileId } from "@/types/profiles";
import { activeSyncServerUrl } from "./active-sync-server";
import { askAboutOffers } from "./asked-offers";
import { nextMatchSkinsOn } from "@/lib/next-match-skins";
import { type CyclePolicy, cyclePolicy, mayTouchNow } from "./cycle-policy";
import {
  type ExecutionEvent,
  type ExecutorPort,
  executePlan,
  type Readiness,
} from "./execute-plan";
import { type SquadSkinResolver, squadSkinResolver } from "./squad-skin-tree";
import {
  awaitsSharedFileChoice,
  clearFileChoice,
  markNeedsFileChoice,
  markNeedsVariantChoice,
  retrySharedFileChoices,
  useNeedsFileChoice,
} from "./file-choice-store";
import { hotSwapSkins } from "./hot-swap-skins";
import {
  NO_FRIEND_SKINS,
  removeNextMatchSkins,
  settlePreviousSkinSession,
  updateNextMatch,
} from "./hot-swap";
import { offeredAtLaunch, skinsAwaitingDownload } from "./launch-missing-skins";
import { memberLabel } from "./member-label";
import { squadOffers } from "./offers";
import { applyOwnSkinPicks, releaseHeldOffers } from "./own-skin-picks";
import { warnAboutOwnSkin } from "./own-skin-warning";
import { mayTouchProfile } from "./profile-gate";
import {
  acceptedProposals,
  acceptedRemoteIds,
  failedSkinKeys,
  failProposal,
  listProposals,
  type ProposalDraft,
  releaseFriendSkin,
  settleKeptHeroProposals,
  settleProposal,
  settleWithdrawnProposals,
  unlistProposals,
} from "./proposals";
import { hasSquadWork, sameRecord } from "./provenance";
import { plannedFriendSkins, usePlannedSkins } from "./readiness";
import {
  type CycleOutcome,
  changingFiles,
  type MissingSquadSkin,
  type ReceptionTrigger,
  requestReception,
  skinSession,
} from "./reception";
import {
  activeSkinsByHero,
  downloadAheadMembers,
  filesToDownload,
  friendSkinHeroes,
  friendSkinsToInstall,
  isSettling,
  offersInclude,
  outdatedRecords,
  publishingMembers,
  receiverVerdicts,
  squadMembers,
  staleDismissals,
} from "./reception-input";
import { dismissedKey, planReconciliation } from "./reconcile";
import type {
  InstallAction,
  Offer,
  ReconciliationPlan,
} from "./reconcile.types";
import { useSquadActivity } from "./squad-activity";
import { mayStartSquadDownload, unusedSquadDownloads } from "./squad-downloads";
import { cleanUpSquadsHud } from "./squads-hud-library";
import { squadsQuery } from "./use-squads";
import { within } from "./within";

const logger = createLogger("squad-reception");

const CATALOG_CHUNK = 500;
const MAX_PASSES = 2;
const SWAP_ANALYTICS: SwapAnalytics = {
  analyticsEntryPoint: "other",
  analyticsOperationKind: "enable",
};
const BLOCKED: CycleOutcome = { kind: "blocked" };

type Swap = ReturnType<typeof useUnattendedModSwap>;
type SignedInSquads = { steamId: string; squads: Squad[] };

/** Notices this app session already gave; a restart gives them again. */
const shownNotices = new Set<string>();

/** True the first time `key` is noticed this session. */
const noticeOnce = (key: string): boolean => {
  if (shownNotices.has(key)) return false;
  shownNotices.add(key);
  return true;
};

/** Null when the server says the user is signed out or not let in; throws when it cannot say. */
const fetchSquads = async (
  origin: string,
  signal: AbortSignal,
): Promise<SignedInSquads | null> => {
  const status = await queryClient.fetchQuery({
    ...syncLoginStatusQuery(origin),
    staleTime: REFETCH_INTERVAL_SQUADS,
    meta: { skipGlobalErrorHandler: true },
  });
  if (signal.aborted || !status.signedIn || status.steamId === null)
    return null;
  try {
    const squads = await queryClient.fetchQuery(squadsQuery(origin));
    return { steamId: status.steamId, squads };
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return null;
    }
    throw error;
  }
};

type CatalogLookup = {
  mods: Map<string, ModDto>;
  /**
   * False until the catalog has finished a full crawl: before that a missing
   * mod proves nothing, and planning on it would take every friend skin back off.
   */
  complete: boolean;
};

/** Null while the catalog cannot be read at all. */
export const lookUpCatalog = async (
  remoteIds: readonly string[],
): Promise<CatalogLookup | null> => {
  const status = await inspectGameBananaCatalog();
  if (!status.available) return null;
  const mods = new Map<string, ModDto>();
  // The favorites filter takes slugs; an empty one would match everything.
  for (let start = 0; start < remoteIds.length; start += CATALOG_CHUNK) {
    const page = await queryGameBananaCatalog({
      ...CATALOG_QUERY_DEFAULTS,
      favorites: remoteIds.slice(start, start + CATALOG_CHUNK),
    });
    for (const mod of page.items) mods.set(mod.remoteId, mod);
  }
  return { mods, complete: status.lastFullSyncAt !== null };
};

const logPendingSkins = (
  friendSkinIds: Iterable<string>,
  { mods, complete }: CatalogLookup,
) => {
  if (complete) return;
  const pending = [...friendSkinIds].filter((id) => !mods.has(id)).length;
  if (pending === 0 || !noticeOnce("catalog-pending-skins")) return;
  logger
    .withMetadata({ pending })
    .info("Friend skins missing from the catalog wait for its first full sync");
};

/** Every uninstall and delete funnels into the store, so its state is where user overrides show. */
const releaseOutdatedRecords = (state: State) => {
  const { released, orphaned } = outdatedRecords(state.friendSkinRecords, {
    ...state.profiles,
    [state.activeProfileId]: { mods: state.localMods },
  });
  for (const record of released) releaseFriendSkin(record);
  for (const record of orphaned) state.dropFriendSkinRecord(record);
};

type CycleContext = {
  policy: CyclePolicy;
  signal: AbortSignal;
  swap: Swap;
  profile: SwapProfile;
  catalog: ReadonlyMap<string, ModDto>;
  memberNames: ReadonlyMap<string, string>;
  plan: ReconciliationPlan;
  resolver: SquadSkinResolver;
};

const memberNameOf = (context: CycleContext, memberId: string) =>
  context.memberNames.get(memberId) ?? memberId;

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

const executorPort = (context: CycleContext): ExecutorPort => {
  const { policy, signal, swap, profile, catalog, plan, resolver } = context;
  const sharedMods = new Map(
    plan.flatMap((action) =>
      action.kind === "install" ? [[action.mod.remoteId, action.mod]] : [],
    ),
  );
  const friendSkins = friendSkinsToInstall(
    plan,
    usePersistedStore
      .getState()
      .friendSkinRecords.filter((record) => record.profileId === profile.id),
  );
  const trees = new Map<string, ModFileTree | null>();
  // Resolved once, with the user's own skins still installed, so their file
  // choice is reused when they go back on.
  const installTree = async (mod: LocalMod) => {
    if (!trees.has(mod.remoteId)) {
      trees.set(
        mod.remoteId,
        mod.usesCriticalPaths
          ? null
          : await resolver.resolveSquadSkinTree(
              mod,
              friendSkins.get(mod.remoteId),
            ),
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
    if (!mod) {
      // Not in the library: it never goes on only while its shared selection is known to give no files.
      const shared = sharedMods.get(remoteId);
      return shared && awaitsSharedFileChoice(shared) ? "never" : "notYet";
    }
    if (mod.status === ModStatus.Installed) return "ready";
    if (isModBusy(mod.status) || awaitsDownload(mod.status)) return "notYet";
    if (!isOnDisk(mod.status)) return "never";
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
      const result = await within(
        getGameBananaCatalogDownloads(mod.remoteId),
        null,
        signal,
      );
      if (!result || signal.aborted) return;
      const { downloads } = result;
      const files = filesToDownload(downloads, mod.selectedFiles);
      if (files.length === 0) {
        markNeedsFileChoice(mod.remoteId, listed.name, mod.selectedFiles);
        return;
      }
      clearFileChoice(mod.remoteId);
      // A launch may have begun, the game started, the profile changed or the mod been added while the files were listed.
      const running = await isGameRunning().catch(() => true);
      if (
        signal.aborted ||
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

  return {
    stopped: () => signal.aborted,
    canChangeFiles: async () =>
      mayTouchNow(policy, profile.id) &&
      !(await isGameRunning().catch(() => true)),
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
      // An install goes into whichever profile is active; a swap under way finishes even once a launch holds reception.
      return mod &&
        tree &&
        mayTouchProfile(usePersistedStore.getState(), profile.id, false)
        ? swap.installMod(mod, tree, SWAP_ANALYTICS, profile)
        : false;
    },
    fileUnit: changingFiles,
    download: policy.downloads ? download : null,
    saveRecord: (record) =>
      usePersistedStore.getState().saveFriendSkinRecord(record),
    dropRecord: (record) =>
      usePersistedStore.getState().dropFriendSkinRecord(record),
    persist: () => flushPendingWrites(10_000),
  };
};

const draftOf = (
  context: CycleContext,
  memberId: string,
  heroKey: string,
  mod: LoadoutMod,
  replacesOwnSkin: boolean,
): ProposalDraft => ({
  profileId: context.profile.id,
  memberId,
  heroKey,
  remoteId: mod.remoteId,
  memberName: memberNameOf(context, memberId),
  modName: context.catalog.get(mod.remoteId)?.name ?? mod.remoteId,
  mod: context.catalog.get(mod.remoteId) ?? findMod(mod.remoteId),
  replacesOwnSkin,
});

/** Tells the user what the plan leaves off and what it asks, before any file changes. */
const reportPlan = (context: CycleContext) => {
  const recordActivity = useSquadActivity.getState().record;
  for (const action of context.plan) {
    if (action.kind === "skip") {
      const key = `skipped:${action.reason}:${dismissedKey(action.memberId, action.heroKey, action.remoteId)}`;
      if (!noticeOnce(key)) continue;
      recordActivity({
        kind: "skipped",
        heroKey: action.heroKey,
        memberName: memberNameOf(context, action.memberId),
        reason: action.reason,
        key,
      });
      logger
        .withMetadata({
          heroKey: action.heroKey,
          remoteId: action.remoteId,
          reason: action.reason,
        })
        .info("Left a squad skin off");
    }
    if (action.kind === "propose") {
      recordActivity({
        kind: "proposed",
        heroKey: action.heroKey,
        memberName: memberNameOf(context, action.memberId),
        key: `proposed:${action.replacesOwnSkin ? "own" : "new"}:${dismissedKey(action.memberId, action.heroKey, action.mod.remoteId)}`,
      });
    }
    if (action.kind === "defer") {
      const { record } = action.action;
      recordActivity({
        kind: "deferred",
        heroKey: record.heroKey,
        memberName: memberNameOf(context, record.memberId),
        key: `deferred:${record.profileId}:${record.heroKey}:${record.memberId}:${action.action.kind}`,
      });
    }
  }
};

/** Lists the plan's offers and announces the new ones; a launch is no time for a question, so the next cycle asks. */
const announceOffers = (context: CycleContext) => {
  const drafts = context.plan.flatMap((action) =>
    action.kind === "propose"
      ? [
          draftOf(
            context,
            action.memberId,
            action.heroKey,
            action.mod,
            action.replacesOwnSkin,
          ),
        ]
      : [],
  );
  askAboutOffers(listProposals(drafts).map((proposal) => proposal.id));
};

const failedDraft = (context: CycleContext, install: InstallAction) =>
  draftOf(
    context,
    install.record.memberId,
    install.record.heroKey,
    install.mod,
    install.uninstall.length > 0,
  );

/** Maps what the executor did to activity, answers and notices. */
const reportEvents = (
  events: readonly ExecutionEvent[],
  context: CycleContext,
) => {
  const recordActivity = useSquadActivity.getState().record;
  const restores = context.plan.flatMap((action) =>
    action.kind === "restore" ? [action.record] : [],
  );
  for (const event of events) {
    switch (event.kind) {
      case "placed":
        recordActivity({
          kind: "placed",
          heroKey: event.record.heroKey,
          memberName: memberNameOf(context, event.record.memberId),
        });
        break;
      case "restored":
        if (restores.some((restored) => sameRecord(restored, event.record))) {
          recordActivity({ kind: "restored", heroKey: event.record.heroKey });
        }
        break;
      case "released":
        releaseFriendSkin(event.record);
        break;
      case "restoring":
        settleProposal({
          ...event.record,
          remoteId: event.record.placedRemoteId,
        });
        break;
      case "failed":
        failProposal(failedDraft(context, event.install));
        recordActivity({
          kind: "failed",
          heroKey: event.install.record.heroKey,
          memberName: memberNameOf(context, event.install.record.memberId),
        });
        break;
      case "ownSkinStuckOff": {
        if (!noticeOnce(`stuckOff:${context.profile.id}:${event.remoteId}`)) {
          break;
        }
        logger
          .withMetadata({ remoteId: event.remoteId })
          .warn("The user's own skin cannot go back on unattended");
        const mod = findMod(event.remoteId);
        warnAboutOwnSkin(
          i18n.t("squads.reception.ownSkinStuckOff", {
            mod: mod?.name ?? event.remoteId,
          }),
          modStateToastId(event.remoteId),
          mod,
        );
        break;
      }
    }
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
  offers: readonly Offer[],
  profileId: ProfileId,
  policy: CyclePolicy,
): Promise<void> => {
  const unused = unusedSquadDownloads({
    squadCount,
    offers,
    library: usePersistedStore.getState(),
    accepted: acceptedRemoteIds(),
  });
  for (const remoteId of unused) {
    if (!mayTouchNow(policy, profileId)) return;
    const current = usePersistedStore.getState();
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

/** Nothing for friends' skins to do: no offer is listed and none goes on. */
const nothingToReceive = (): CycleOutcome => {
  unlistProposals();
  usePlannedSkins.setState({ remoteIds: [] });
  return { kind: "idle", nextMatch: NO_FRIEND_SKINS };
};

/** Brings the offers' bookkeeping up to date with what the members now publish. */
const settleOffers = (
  members: Parameters<typeof publishingMembers>[0],
  offers: readonly Offer[],
) => {
  const state = usePersistedStore.getState();
  const stale = staleDismissals(
    Object.keys(state.dismissedFriendSkins),
    members,
    offers,
  );
  if (stale.length > 0) state.forgetFriendSkinDismissals(stale);
  releaseHeldOffers(offers);
  settleWithdrawnProposals(publishingMembers(members), offersInclude(offers));
  settleKeptHeroProposals(new Set(state.keepOwnSkinHeroes));
  retrySharedFileChoices(
    offers,
    new Set(usePersistedStore.getState().localMods.map((mod) => mod.remoteId)),
  );
};

/** One plan and its execution. */
const planAndApply = async (
  policy: CyclePolicy,
  signal: AbortSignal,
  swap: Swap,
): Promise<CycleOutcome> => {
  const before = usePersistedStore.getState();
  if (!mayTouchNow(policy, before.activeProfileId)) return BLOCKED;
  releaseOutdatedRecords(before);
  // With the Squads switch off, only taking friends' skins back off is left.
  const origin = activeSyncServerUrl(before);
  if (!hasSquadWork(origin, usePersistedStore.getState().friendSkinRecords)) {
    // Without a squad no offer waits, and none should be dismissed later.
    releaseHeldOffers([]);
    return nothingToReceive();
  }
  if (before.localMods.some(isSettling)) return BLOCKED;

  const profileId: ProfileId = before.activeProfileId;
  // Missing data must stop the cycle: planning without it restores everything.
  const signedIn =
    origin === null
      ? null
      : await within(fetchSquads(origin, signal), null, signal);
  if (signal.aborted) return BLOCKED;
  const records = usePersistedStore
    .getState()
    .friendSkinRecords.filter((record) => record.profileId === profileId);
  if (signedIn === null) {
    releaseHeldOffers([]);
    if (records.length === 0) return nothingToReceive();
    unlistProposals();
  }
  const members = signedIn
    ? squadMembers(
        signedIn.squads,
        signedIn.steamId,
        usePersistedStore.getState(),
        Date.now(),
        policy.gameRunning,
      )
    : [];
  const offers = squadOffers(members);
  if (signedIn) settleOffers(members, offers);
  const friendSkins = friendSkinHeroes(offers, records);
  const lookup =
    members.length > 0
      ? await within(lookUpCatalog([...friendSkins.keys()]), null, signal)
      : { mods: new Map<string, ModDto>(), complete: true };
  if (signal.aborted || lookup === null) return BLOCKED;
  logPendingSkins(friendSkins.keys(), lookup);
  const catalog = lookup.mods;
  if (signedIn && policy.removesUnused) {
    await removeUnusedSquadDownloads(
      signedIn.squads.length,
      offers,
      profileId,
      policy,
    );
  }

  const state = usePersistedStore.getState();
  if (signal.aborted || !mayTouchNow(policy, profileId)) return BLOCKED;
  const plan = planReconciliation({
    profileId,
    members,
    offers,
    activeSkins: activeSkinsByHero(state.localMods),
    records: state.friendSkinRecords,
    verdicts: receiverVerdicts(
      friendSkins,
      records.flatMap((record) => record.displacedRemoteIds),
      state.localMods,
      catalog,
      lookup.complete,
    ),
    allowNsfw: selectAllowNsfwFromSquads(state),
    gameRunning: policy.gameRunning,
    launching: policy.launching,
    keepOwnSkinHeroes: new Set(state.keepOwnSkinHeroes),
    dismissed: new Set([
      ...Object.keys(state.dismissedFriendSkins),
      ...failedSkinKeys(),
    ]),
    accepted: acceptedProposals(profileId),
    downloadAhead:
      signedIn && state.downloadInBackground
        ? downloadAheadMembers(signedIn.squads, signedIn.steamId, state)
        : new Set(),
  });
  const memberNames = new Map(
    signedIn?.squads.flatMap((squad) =>
      squad.members.map((member) => [member.steamId, memberLabel(member)]),
    ),
  );
  const profileFolder = state.getActiveProfile()?.folderName ?? null;
  const nextMatch = {
    skins: hotSwapSkins(plan, state.localMods),
    memberNames,
    profileFolder,
  };
  usePlannedSkins.setState({
    remoteIds: plannedFriendSkins(
      plan,
      state.friendSkinRecords.filter(
        (record) => record.profileId === profileId,
      ),
    ),
  });
  const context: CycleContext = {
    policy,
    signal,
    swap,
    profile: { id: profileId, folder: profileFolder },
    catalog,
    memberNames,
    plan,
    resolver: squadSkinResolver(profileFolder),
  };
  if (plan.length === 0) {
    if (signedIn && policy.asks) announceOffers(context);
    return { kind: "idle", nextMatch };
  }

  reportPlan(context);
  const missing = policy.launching ? missingAtLaunch(context) : [];
  const result = await executePlan(plan, executorPort(context));
  reportEvents(result.events, context);
  if (signal.aborted) return BLOCKED;
  if (signedIn && policy.asks) announceOffers(context);
  return { kind: "applied", nextMatch, missing, result };
};

/**
 * Brings the active profile to the squad's skins: restores what friends no
 * longer share, applies auto members' skins and accepted offers, and asks
 * about ask members'. Receiving needs only a signed-in server; sharing one's
 * own skins is separate.
 */
export const receptionCycle = async (
  trigger: ReceptionTrigger,
  signal: AbortSignal | undefined,
  swap: Swap,
): Promise<CycleOutcome> => {
  if (!(await storageReady()).ok) return BLOCKED;
  const session = skinSession();
  const current = signal ? AbortSignal.any([signal, session]) : session;
  await cleanUpSquadsHud();
  const policy = await cyclePolicy(trigger);
  if (current.aborted) return BLOCKED;
  const mayTouchActive = () =>
    mayTouchNow(policy, usePersistedStore.getState().activeProfileId);
  // The next-match skins go before the installs that waited for the game to
  // close; the skins picked in game go on before friends' skins are planned.
  if (!policy.gameRunning) {
    if (!(await removeNextMatchSkins())) return BLOCKED;
    await applyOwnSkinPicks(swap, mayTouchActive, current);
  } else if (policy.updatesNextMatch && mayTouchActive()) {
    const reset = await settlePreviousSkinSession();
    const state = usePersistedStore.getState();
    // A replacement server may not answer. Restore local picks before contacting it.
    if (
      reset &&
      !current.aborted &&
      mayTouchActive() &&
      activeSyncServerUrl(state) &&
      nextMatchSkinsOn(state) &&
      state.ownSkinPicks.length > 0
    ) {
      await updateNextMatch(true, true, NO_FRIEND_SKINS, false);
    }
  }
  let outcome: CycleOutcome = BLOCKED;
  try {
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      if (current.aborted) return BLOCKED;
      outcome = await planAndApply(policy, current, swap);
      if (outcome.kind !== "applied" || !outcome.result.failed) break;
    }
  } finally {
    // Also after a failed cycle, so the option turned off still takes the skins out.
    if (policy.updatesNextMatch && !session.aborted) {
      await updateNextMatch(
        policy.gameRunning,
        nextMatchSkinsOn(usePersistedStore.getState()),
        outcome.kind === "blocked" ? null : outcome.nextMatch,
        !mayTouchActive(),
      );
    }
  }
  return outcome;
};
