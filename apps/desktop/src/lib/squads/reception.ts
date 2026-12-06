import type { LoadoutMod, ModDto } from "@deadlock-mods/shared";
import { toast } from "@deadlock-mods/ui/components/sonner";
import type { ReactElement } from "react";
import { create } from "zustand";
import i18n from "@/lib/i18n";
import type { SquadSkinsOutcome } from "@/lib/launch-progress";
import { createLogger } from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import type { ProfileId } from "@/types/profiles";
import type { ModFileTree } from "@/types/mods";
import {
  awaitsFileChoice,
  type FileChoice,
  isStaleChoice,
  withTriedSelection,
} from "./file-choice";
import { activeSyncServerUrl } from "./active-sync-server";
import type { PublishedOffers } from "./reception-input";
import type { Readiness } from "./execute-plan";
import { dismissedKey, parseDismissedKey } from "./reconcile";
import type { SquadMemberState } from "./reconcile.types";
import {
  latestActivityId,
  placedSince,
  useSquadActivity,
} from "./squad-activity";

const logger = createLogger("squad-reception");

export const LAUNCH_RECEPTION_TIMEOUT_MS = 4000;
const PROPOSAL_TOAST_MS = 20_000;
const NEEDS_FILE_CHOICE_TOAST_ID = "squad-needs-file-choice";
/** Clear of the page bar, where the Squads page keeps its controls. */
const SQUAD_TOAST_POSITION = "bottom-right";

export type ReceptionTrigger =
  | "startup"
  | "poll"
  | "signIn"
  | "gameClosed"
  | "change"
  | "accept"
  | "launch";

export type ReceptionCycle = (
  trigger: ReceptionTrigger,
  signal: AbortSignal | undefined,
) => Promise<void>;

/** What this app session learned; a restart starts over and planning repairs the rest from disk. */
export const receptionSession = {
  /** Notice keys already shown or logged. */
  shown: new Set<string>(),
  /** The proposal last announced per profile, friend and hero. */
  announced: new Map<string, FriendSkin & Pick<SquadProposal, "key">>(),
  /** `dismissedKey`s of friend skins that could not go on unattended. */
  failed: new Set<string>(),
  /** Skins a friend now shares with a file selection not tried yet. */
  retrying: new Set<string>(),
  /**
   * Files the user picked for a skin with several VPKs, by remote id: on the
   * Squads page for a friend's skin, or in the Wardrobe for their own.
   * shortcut: lost on app restart, so a wardrobe pick still waiting then is
   * dropped at game close; persist it per mod if users hit that.
   */
  chosen: new Map<string, ModFileTree>(),
};

let openModPage: (remoteId: string) => void = () => undefined;

/** Registered by the renderer, which can reach the router. */
export const setModPageOpener = (open: (remoteId: string) => void): void => {
  openModPage = open;
};

/** Friend skins whose files cannot be picked without asking, by remote id. */
export const useNeedsFileChoice = create<{
  mods: ReadonlyMap<string, FileChoice>;
}>()(() => ({ mods: new Map() }));

export const needsFileChoice = (remoteId: string): boolean =>
  useNeedsFileChoice.getState().mods.has(remoteId);

/** True when this copy's file selection was already tried and gave no files. */
export const awaitsSharedFileChoice = (
  shared: Pick<LoadoutMod, "remoteId" | "selectedFiles" | "selectedVpks">,
): boolean =>
  awaitsFileChoice(
    useNeedsFileChoice.getState().mods.get(shared.remoteId),
    shared,
  );

export const clearFileChoice = (remoteId: string): void => {
  if (!needsFileChoice(remoteId)) return;
  const mods = new Map(useNeedsFileChoice.getState().mods);
  mods.delete(remoteId);
  useNeedsFileChoice.setState({ mods });
};

/**
 * A friend now sharing an untried file selection gets another try at a skin
 * that failed for want of files. A settled choice is dropped, and a failure to
 * put a skin on stands.
 */
export const retrySharedFileChoices = (
  members: readonly SquadMemberState[],
  inLibrary: ReadonlySet<string>,
): void => {
  const { mods } = useNeedsFileChoice.getState();
  receptionSession.retrying.clear();
  for (const member of members) {
    for (const hero of member.published?.loadout.heroes ?? []) {
      for (const mod of hero.mods) {
        const choice = mods.get(mod.remoteId);
        if (!choice) continue;
        if (isStaleChoice(choice, inLibrary.has(mod.remoteId))) {
          clearFileChoice(mod.remoteId);
          continue;
        }
        if (awaitsFileChoice(choice, mod)) continue;
        receptionSession.retrying.add(mod.remoteId);
        receptionSession.failed.delete(
          dismissedKey(member.memberId, hero.heroKey, mod.remoteId),
        );
      }
    }
  }
};

/** A skin not in the library: it never goes on only while its shared selection is known to give no files. */
export const undownloadedReadiness = (
  shared: LoadoutMod | undefined,
): Readiness => (shared && awaitsSharedFileChoice(shared) ? "never" : "notYet");

/** Leaves the skin undownloaded this session; one toast, replaced as more are found, names them all. */
export const markNeedsFileChoice = (
  remoteId: string,
  modName: string,
  selectedFiles: readonly string[] | undefined,
): void => {
  const current = useNeedsFileChoice.getState().mods;
  if (awaitsFileChoice(current.get(remoteId), { selectedFiles })) return;
  const mods = new Map(current).set(
    remoteId,
    withTriedSelection(
      current.get(remoteId),
      { kind: "files", name: modName },
      { selectedFiles },
    ),
  );
  useNeedsFileChoice.setState({ mods });
  receptionSession.retrying.delete(remoteId);
  logger
    .withMetadata({ remoteId })
    .info("A squad skin needs a file choice, so it is not downloaded");
  const inLibrary = new Set(
    usePersistedStore.getState().localMods.map((mod) => mod.remoteId),
  );
  const pending = [...mods].filter(
    ([id, choice]) =>
      choice.kind === "files" &&
      !inLibrary.has(id) &&
      !receptionSession.retrying.has(id),
  );
  const [only, ...others] = pending;
  toast.info(
    i18n.t("squads.reception.needsFileChoice", { count: pending.length }),
    {
      id: NEEDS_FILE_CHOICE_TOAST_ID,
      position: SQUAD_TOAST_POSITION,
      description: i18n.t("squads.reception.needsFileChoiceBody", {
        count: pending.length,
        mod: pending.map(([, choice]) => choice.name).join(", "),
      }),
      action:
        only && others.length === 0
          ? {
              label: i18n.t("squads.reception.openMod"),
              onClick: () => openModPage(only[0]),
            }
          : undefined,
    },
  );
};

/** A downloaded friend's skin whose VPKs no shared pick settles; the friend's row offers the choice. */
export const markNeedsVariantChoice = (
  remoteId: string,
  modName: string,
  tree: ModFileTree,
  shared: Pick<LoadoutMod, "selectedVpks">,
): void => {
  const current = useNeedsFileChoice.getState().mods;
  if (awaitsFileChoice(current.get(remoteId), shared)) return;
  useNeedsFileChoice.setState({
    mods: new Map(current).set(
      remoteId,
      withTriedSelection(
        current.get(remoteId),
        { kind: "variant", name: modName, tree },
        shared,
      ),
    ),
  });
  receptionSession.retrying.delete(remoteId);
  logger
    .withMetadata({ remoteId })
    .info("A squad skin needs a choice between its VPKs, so it is left off");
};

/**
 * Keeps the user's pick for the next cycle and lets it try the skin again.
 * Not an answer: an ask member's skin still goes on only once accepted.
 */
export const chooseSharedVariant = (
  remoteId: string,
  tree: ModFileTree,
): void => {
  receptionSession.chosen.set(remoteId, tree);
  clearFileChoice(remoteId);
  for (const key of receptionSession.failed) {
    if (parseDismissedKey(key)?.remoteId === remoteId) {
      receptionSession.failed.delete(key);
    }
  }
  void requestReception("change");
};

/** A friend's skin the launch would put on, if only it were downloaded. */
export type MissingSquadSkin = {
  memberId: string;
  memberName: string;
  heroKey: string;
  mod: LoadoutMod;
  listed: ModDto;
};

let launchMissing: MissingSquadSkin[] = [];

/** Set by the launch cycle before it applies its plan. */
export const reportLaunchMissing = (skins: MissingSquadSkin[]): void => {
  launchMissing = skins;
};

export type SquadProposal = {
  key: string;
  profileId: ProfileId;
  memberId: string;
  memberName: string;
  heroKey: string;
  remoteId: string;
  modName: string;
  replacesOwnSkin: boolean;
};

/** An answer holds for the profile it was given in. */
const acceptedKey = ({
  profileId,
  key,
}: Pick<SquadProposal, "profileId" | "key">) => `${profileId}:${key}`;

type SquadProposalsState = {
  /** Ask-mode proposals of the latest cycle, for the squads panel. */
  proposals: SquadProposal[];
  /** `acceptedKey`s of proposals answered with Install this session. */
  accepted: ReadonlySet<string>;
  setProposals: (proposals: SquadProposal[]) => void;
};

export const useSquadProposals = create<SquadProposalsState>()((set) => ({
  proposals: [],
  accepted: new Set(),
  setProposals: (proposals) => set({ proposals }),
}));

export const isProposalAccepted = (
  accepted: ReadonlySet<string>,
  proposal: Pick<SquadProposal, "profileId" | "key">,
): boolean => accepted.has(acceptedKey(proposal));

type FriendSkin = Pick<
  SquadProposal,
  "profileId" | "memberId" | "heroKey" | "remoteId"
>;

const proposalSlot = ({ profileId, memberId, heroKey }: FriendSkin) =>
  [profileId, memberId, heroKey].join(":");

const dropAcceptance = (profileId: ProfileId, key: string) =>
  useSquadProposals.setState(({ accepted }) => {
    const next = new Set(accepted);
    next.delete(acceptedKey({ profileId, key }));
    return { accepted: next };
  });

/**
 * True when the proposal differs from the one last announced for its friend
 * and hero, whose answer then no longer holds. An unchanged proposal stays
 * quiet whatever else the friend changes.
 */
export const announceProposal = (proposal: SquadProposal): boolean => {
  const slot = proposalSlot(proposal);
  const previous = receptionSession.announced.get(slot);
  if (previous?.key === proposal.key) return false;
  receptionSession.announced.set(slot, proposal);
  if (previous) dropAcceptance(proposal.profileId, previous.key);
  return true;
};

/** Answers about skins a friend still publishing no longer lists stop holding: listed again, they are asked again. */
export const settleWithdrawnProposals = ({
  publishing,
  offered,
}: PublishedOffers): void => {
  for (const proposal of receptionSession.announced.values()) {
    if (
      publishing.has(proposal.memberId) &&
      !offered.has(
        dismissedKey(proposal.memberId, proposal.heroKey, proposal.remoteId),
      )
    ) {
      settleProposal(proposal);
    }
  }
};

/** The skin was refused or taken off: offered again, it is a new question. */
export const settleProposal = (skin: FriendSkin): void => {
  const slot = proposalSlot(skin);
  const announced = receptionSession.announced.get(slot);
  if (announced?.remoteId !== skin.remoteId) return;
  receptionSession.announced.delete(slot);
  dropAcceptance(skin.profileId, announced.key);
};

let cycle: ReceptionCycle | null = null;
let tail: Promise<void> = Promise.resolve();
let queued: Promise<void> | null = null;
let running = false;
let fileWork: Promise<void> = Promise.resolve();

/** Runs one swap or restore, and lets a launch wait for the one in flight. */
export const changingFiles = (unit: () => Promise<void>): Promise<void> => {
  const done = unit();
  fileWork = done.catch(() => undefined);
  return done;
};

/** Resolves once no swap or restore is in flight, with no deadline: a file change once begun is never cut off. */
const fileChangesSettled = async (): Promise<void> => {
  let current: Promise<void>;
  do {
    current = fileWork;
    await current;
  } while (current !== fileWork);
};

/** Registered by the renderer mounted inside the install dialogs' providers. */
export const setReceptionCycle = (next: ReceptionCycle | null): void => {
  cycle = next;
};

export const isReceptionRunning = (): boolean => running;

const runCycle = async (
  trigger: ReceptionTrigger,
  signal: AbortSignal | undefined,
) => {
  if (!cycle) return;
  running = true;
  const activity = useSquadActivity.getState();
  activity.setSyncing(true);
  try {
    await cycle(trigger, signal);
    activity.setCycleFailed(false);
  } catch (error) {
    activity.setCycleFailed(true);
    logger
      .withMetadata({ trigger })
      .withError(error)
      .warn("Squad skin reception stopped; the next cycle picks it up");
  } finally {
    running = false;
    activity.setSyncing(false);
  }
};

/**
 * Runs one cycle after the current one, never two at once. A request while
 * another waits joins it, since that one reads the latest state anyway; the
 * launch always gets its own. Never rejects.
 */
export const requestReception = (
  trigger: ReceptionTrigger,
  signal?: AbortSignal,
): Promise<void> => {
  if (queued && trigger !== "launch") return queued;
  const next = tail.then(() => {
    if (queued === next) queued = null;
    return runCycle(trigger, signal);
  });
  if (trigger !== "launch") queued = next;
  tail = next;
  return next;
};

const withinMs = async (
  work: Promise<void>,
  ms: number,
  stop: AbortSignal,
): Promise<void> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      work,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms);
        stop.addEventListener("abort", () => resolve());
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * One wait budget for the network waits squad skins add to a launch. Past it,
 * or once `cancel` aborts, no new swap starts, but the launch still waits for
 * a swap already running. Never rejects.
 */
export const launchReceptionBudget = (
  cancel: AbortSignal,
  totalMs = LAUNCH_RECEPTION_TIMEOUT_MS,
) => {
  let left = totalMs;
  let missing: MissingSquadSkin[] = [];
  const spend = async (work: Promise<void>, stop: AbortSignal) => {
    const started = Date.now();
    await withinMs(work, left, stop);
    left = Math.max(0, left - (Date.now() - started));
  };
  return {
    /** Lets a swap or restore in flight finish, before the randomizer rolls and before the game starts. */
    settle: fileChangesSettled,
    /** Skins `receive` could not put on for want of a download; empty unless its cycle finished in time. */
    missing: (): MissingSquadSkin[] => missing,
    /** Puts squad skins on, after the randomizer and before the game starts. */
    receive: async (): Promise<SquadSkinsOutcome> => {
      const syncServerUrl = activeSyncServerUrl(usePersistedStore.getState());
      const mark = latestActivityId();
      let checked = false;
      if (syncServerUrl !== null && left > 0 && !cancel.aborted) {
        const deadline = new AbortController();
        const stop = () => deadline.abort();
        cancel.addEventListener("abort", stop);
        launchMissing = [];
        try {
          await spend(
            requestReception("launch", deadline.signal).then(() => {
              checked = !useSquadActivity.getState().cycleFailed;
              missing = checked ? launchMissing : [];
            }),
            deadline.signal,
          );
        } finally {
          cancel.removeEventListener("abort", stop);
          deadline.abort();
        }
      }
      await fileChangesSettled();
      const count = placedSince(mark);
      if (count > 0) return { kind: "placed", count };
      return { kind: syncServerUrl === null || checked ? "none" : "skipped" };
    },
  };
};

/** One toast per pick, so asking again replaces the toast instead of stacking a second. */
export const proposalToastId = (skin: FriendSkin): string =>
  `${skin.profileId}:${dismissedKey(skin.memberId, skin.heroKey, skin.remoteId)}`;

/** Questions about kept heroes close, and their answers stop holding, so allowing the hero again asks again. */
export const settleKeptHeroProposals = (kept: ReadonlySet<string>): void => {
  for (const proposal of receptionSession.announced.values()) {
    if (!kept.has(proposal.heroKey)) continue;
    toast.dismiss(proposalToastId(proposal));
    settleProposal(proposal);
  }
};

export const keepOwnSkin = (heroKey: string): void => {
  usePersistedStore.getState().setKeepOwnSkin(heroKey, true);
  settleKeptHeroProposals(new Set([heroKey]));
  const { proposals, setProposals } = useSquadProposals.getState();
  setProposals(proposals.filter((entry) => entry.heroKey !== heroKey));
  // The store change made while a cycle runs schedules nothing.
  void requestReception("change");
};

/** The next cycle plans afresh and swaps only if the proposal still stands. */
export const acceptProposal = (proposal: SquadProposal): void => {
  toast.dismiss(proposalToastId(proposal));
  if (
    usePersistedStore.getState().keepOwnSkinHeroes.includes(proposal.heroKey)
  ) {
    return;
  }
  announceProposal(proposal);
  usePersistedStore.getState().keepSquadDownload(proposal.remoteId);
  useSquadProposals.setState(({ accepted }) => ({
    accepted: new Set(accepted).add(acceptedKey(proposal)),
  }));
  void requestReception("accept");
};

export const ignoreProposal = (proposal: SquadProposal): void => {
  usePersistedStore
    .getState()
    .dismissFriendSkin(
      dismissedKey(proposal.memberId, proposal.heroKey, proposal.remoteId),
    );
  settleProposal(proposal);
  toast.dismiss(proposalToastId(proposal));
  const { proposals, setProposals } = useSquadProposals.getState();
  setProposals(proposals.filter((entry) => entry.key !== proposal.key));
};

type ProposalToastRenderer = (proposal: SquadProposal) => ReactElement;

let renderProposalToast: ProposalToastRenderer | null = null;

/** Registered by the renderer, which owns the offer's layout; without it the offer is a plain toast. */
export const setProposalToastRenderer = (
  render: ProposalToastRenderer | null,
): void => {
  renderProposalToast = render;
};

export const showProposalToast = (proposal: SquadProposal): void => {
  const id = proposalToastId(proposal);
  const render = renderProposalToast;
  if (render) {
    toast.custom(() => render(proposal), {
      id,
      position: SQUAD_TOAST_POSITION,
      duration: PROPOSAL_TOAST_MS,
      style: { height: "auto" },
    });
    return;
  }
  const body = i18n.t("squads.reception.proposalBody", {
    name: proposal.memberName,
    mod: proposal.modName,
  });
  toast(i18n.t("squads.reception.proposalTitle", { hero: proposal.heroKey }), {
    id,
    position: SQUAD_TOAST_POSITION,
    duration: PROPOSAL_TOAST_MS,
    description: proposal.replacesOwnSkin
      ? `${body} ${i18n.t("squads.reception.replacesOwnSkin", { hero: proposal.heroKey })}`
      : body,
    action: {
      label: i18n.t("squads.reception.install"),
      onClick: () => acceptProposal(proposal),
    },
    cancel: {
      label: i18n.t("squads.reception.ignore"),
      onClick: () => ignoreProposal(proposal),
    },
  });
};
