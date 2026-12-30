import type { LoadoutMod, ModDto } from "@deadlock-mods/shared";
import { createLogger } from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import { activeSyncServerUrl } from "./active-sync-server";
import type { ExecutionResult } from "./execute-plan";
import type { NextMatchSkins } from "./hot-swap";
import {
  latestActivityId,
  placedSince,
  useSquadActivity,
} from "./squad-activity";
import type { SquadSkinsOutcome } from "./squads-launch.types";
import { within } from "./within";

const logger = createLogger("squad-reception");

export const LAUNCH_RECEPTION_TIMEOUT_MS = 4000;

export type ReceptionTrigger =
  | "startup"
  | "poll"
  | "gameClosed"
  | "change"
  | "accept"
  | "launch";

/** A friend's skin the launch would put on, if only it were downloaded. */
export type MissingSquadSkin = {
  memberId: string;
  memberName: string;
  heroKey: string;
  mod: LoadoutMod;
  listed: ModDto;
};

export type CycleOutcome =
  /** Nothing could be planned now, so the next-match skins stay as they are. */
  | { kind: "blocked" }
  /** Nothing to change in the profile; `nextMatch` is what the next match should show. */
  | { kind: "idle"; nextMatch: NextMatchSkins }
  | {
      kind: "applied";
      nextMatch: NextMatchSkins;
      /** What a launch would put on but has to leave for a later cycle to download. */
      missing: MissingSquadSkin[];
      result: ExecutionResult;
    };

export type ReceptionCycle = (
  trigger: ReceptionTrigger,
  signal: AbortSignal | undefined,
) => Promise<CycleOutcome>;

let cycle: ReceptionCycle | null = null;
let session = new AbortController();
export const skinSession = () => session.signal;
let tail: Promise<CycleOutcome | null> = Promise.resolve(null);
let queued: Promise<CycleOutcome | null> | null = null;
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

/** Null when no cycle is registered or it stopped with an error. */
const runCycle = async (
  trigger: ReceptionTrigger,
  signal: AbortSignal | undefined,
): Promise<CycleOutcome | null> => {
  if (!cycle) return null;
  running = true;
  const activity = useSquadActivity.getState();
  activity.setSyncing(true);
  try {
    const outcome = await cycle(trigger, signal);
    activity.setCycleFailed(false);
    return outcome;
  } catch (error) {
    activity.setCycleFailed(true);
    logger
      .withMetadata({ trigger })
      .withError(error)
      .warn("Squad skin reception stopped; the next cycle picks it up");
    return null;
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
): Promise<CycleOutcome | null> => {
  if (queued && trigger !== "launch") return queued;
  const next = tail.then(() => {
    if (queued === next) queued = null;
    return runCycle(trigger, signal);
  });
  if (trigger !== "launch") queued = next;
  tail = next;
  return next;
};

/** Runs `work` between two cycles, so it never changes a hero's files alongside one. */
export const betweenReceptions = (work: () => Promise<void>): Promise<void> => {
  const done = tail.then(work);
  tail = done.then(
    () => null,
    () => null,
  );
  return done;
};

/** Invalidate old friend data and in-flight writes before rebuilding the active profile. */
export const resetSkinSession = () => {
  session.abort();
  session = new AbortController();
  return requestReception("change");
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
  return {
    /** Lets a swap or restore in flight finish, before the randomizer rolls and before the game starts. */
    settle: fileChangesSettled,
    /** Skins `receive` could not put on for want of a download; empty unless its cycle finished in time. */
    missing: (): MissingSquadSkin[] => missing,
    /** Puts squad skins on, after the randomizer and before the game starts. */
    receive: async (): Promise<SquadSkinsOutcome> => {
      const state = usePersistedStore.getState();
      const syncServerUrl = activeSyncServerUrl(state);
      const mark = latestActivityId();
      let checked = false;
      if (
        syncServerUrl === null &&
        !cancel.aborted &&
        (state.ownSkinPicks.length > 0 || state.friendSkinRecords.length > 0)
      ) {
        // Local picks and restores can still be waiting for game exit when a new launch starts.
        await requestReception("launch", cancel);
      } else if (syncServerUrl !== null && left > 0 && !cancel.aborted) {
        const deadline = new AbortController();
        const stop = () => deadline.abort();
        cancel.addEventListener("abort", stop);
        const started = Date.now();
        try {
          const outcome = await within(
            requestReception("launch", deadline.signal),
            left,
            deadline.signal,
          );
          checked = outcome !== null;
          missing = outcome?.kind === "applied" ? outcome.missing : [];
        } finally {
          left = Math.max(0, left - (Date.now() - started));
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
