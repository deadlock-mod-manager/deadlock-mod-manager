import type { LoadoutMod } from "@deadlock-mods/shared";
import { createLogger } from "@/lib/logger";
import type { ProvenanceRecord } from "./provenance";
import { dismissedKey } from "./reconcile";
import type {
  InstallAction,
  ProposeAction,
  ReconciliationPlan,
  RestoreAction,
  SkipAction,
} from "./reconcile.types";

const logger = createLogger("squad-reception");

/** Whether a mod can go on now without asking the user anything. */
export type Readiness = "ready" | "notYet" | "never";

export interface ExecutorDeps {
  /** True once no new swap may start, as past the launch deadline. */
  stopped: () => boolean;
  /** Checked afresh: the plan's profile is still active and the game is closed. */
  canChangeFiles: () => Promise<boolean>;
  isInstalled: (remoteId: string) => boolean;
  /** For `remoteId` going on while `takesOff` come off and must be able to come back. */
  readiness: (
    remoteId: string,
    takesOff: readonly string[],
  ) => Promise<Readiness>;
  /** Uninstalls only: the downloaded files stay. */
  uninstall: (remoteId: string) => Promise<boolean>;
  /** Refuses once the plan's profile is no longer active. */
  install: (remoteId: string) => Promise<boolean>;
  /** The user's own skin cannot go back on without asking; its record stays for a later cycle. */
  ownSkinStuckOff: (remoteId: string) => void;
  /** Runs one swap or restore, so a launch can let the one in flight finish. */
  fileUnit: (unit: () => Promise<void>) => Promise<void>;
  /** Null while downloads wait for a later cycle, as during a launch. */
  download: ((mod: LoadoutMod) => Promise<void>) | null;
  /** Whether this member's proposed skin downloads before the answer, so Install puts it on at once. */
  downloadAhead: (memberId: string) => boolean;
  saveRecord: (record: ProvenanceRecord) => void;
  dropRecord: (record: ProvenanceRecord) => void;
  /** Resolves true once every record saved so far is on disk. */
  persist: () => Promise<boolean>;
  dismiss: (key: string) => void;
  /** A friend skin that cannot go on this session; planning counts it as dismissed. */
  fail: (key: string) => void;
  /** The friend's skin comes off without the user: offered again, it is asked again. */
  forgetAnswer: (record: ProvenanceRecord) => void;
  isAccepted: (proposeKey: string) => boolean;
  notify: (action: SkipAction | ProposeAction) => void;
}

export type ExecutionResult = {
  /** The game started, the profile changed or a record could not be saved: file changes wait for a later cycle. */
  halted: boolean;
  /** A swap failed and was undone; planning again picks what goes on instead. */
  failed: boolean;
};

type Run = ExecutionResult & {
  /** Released this run: the plan was made before their dismissal and may still offer them. */
  released: Set<string>;
};

const haltIfBlocked = async (
  deps: ExecutorDeps,
  run: ExecutionResult,
): Promise<boolean> => {
  if (!run.halted && (await deps.canChangeFiles())) return false;
  run.halted = true;
  return true;
};

const mayStartSwap = async (
  deps: ExecutorDeps,
  run: ExecutionResult,
): Promise<boolean> => {
  if (deps.stopped()) run.halted = true;
  return !(await haltIfBlocked(deps, run));
};

const saveBeforeFileChange = async (
  record: ProvenanceRecord,
  deps: ExecutorDeps,
  run: ExecutionResult,
): Promise<boolean> => {
  deps.saveRecord({ ...record, swapPending: true });
  if (!(await deps.persist())) {
    logger
      .withMetadata({
        heroKey: record.heroKey,
        remoteId: record.placedRemoteId,
      })
      .error("Could not save the squad skin record, so no file was changed");
    run.halted = true;
    return false;
  }
  // The game can start during the checks and the save, with its guard off.
  return mayStartSwap(deps, run);
};

const takeOff = async (
  remoteIds: readonly string[],
  deps: ExecutorDeps,
): Promise<boolean> => {
  for (const remoteId of remoteIds) {
    if (deps.isInstalled(remoteId) && !(await deps.uninstall(remoteId))) {
      return false;
    }
  }
  return true;
};

/** Takes `uninstall` off and puts `reinstall` back, then drops the record; a failed step leaves it pending for the next cycle. */
const putBack = async (
  record: ProvenanceRecord,
  uninstall: readonly string[],
  reinstall: readonly string[],
  deps: ExecutorDeps,
  run: ExecutionResult,
): Promise<void> => {
  if (!(await takeOff(uninstall, deps))) {
    await haltIfBlocked(deps, run);
    return;
  }
  let stuckOff = false;
  for (const remoteId of reinstall) {
    if (deps.isInstalled(remoteId)) continue;
    const readiness = await deps.readiness(remoteId, []);
    if (readiness === "never") {
      deps.ownSkinStuckOff(remoteId);
      stuckOff = true;
      continue;
    }
    if (readiness === "notYet" || !(await deps.install(remoteId))) {
      await haltIfBlocked(deps, run);
      return;
    }
  }
  if (!stuckOff) deps.dropRecord(record);
};

const swap = async (
  { mod, record, uninstall }: InstallAction,
  deps: ExecutorDeps,
  run: Run,
): Promise<void> => {
  const key = dismissedKey(record.memberId, record.heroKey, mod.remoteId);
  if (run.released.has(key) || !(await mayStartSwap(deps, run))) return;
  const readiness = await deps.readiness(mod.remoteId, uninstall);
  if (readiness === "notYet") return;
  if (readiness === "never") {
    logger
      .withMetadata({ heroKey: record.heroKey, remoteId: mod.remoteId })
      .info("A squad skin cannot go on without asking, so it is left off");
    deps.fail(key);
    run.failed = true;
    return;
  }
  if (!(await saveBeforeFileChange(record, deps, run))) return;

  const tookOff = await takeOff(uninstall, deps);
  const placed = deps.isInstalled(mod.remoteId);
  if (tookOff && !placed && (await haltIfBlocked(deps, run))) {
    // Blocked between the two steps: the user's skin goes back on, not the friend's.
    await putBack(record, [], record.displacedRemoteIds, deps, run);
    return;
  }
  const done = tookOff && (placed || (await deps.install(mod.remoteId)));
  if (done) {
    deps.saveRecord({ ...record, swapPending: false });
    return;
  }
  // Blocked by the game: planning again once it closes finishes or undoes the swap.
  if (await haltIfBlocked(deps, run)) return;
  logger
    .withMetadata({ heroKey: record.heroKey, remoteId: mod.remoteId })
    .warn("A squad skin failed to go on; putting the previous skin back");
  deps.fail(key);
  run.failed = true;
  await putBack(record, [mod.remoteId], record.displacedRemoteIds, deps, run);
};

const restore = async (
  { record, uninstall, reinstall }: RestoreAction,
  deps: ExecutorDeps,
  run: ExecutionResult,
): Promise<void> => {
  deps.forgetAnswer(record);
  if (!(await mayStartSwap(deps, run))) return;
  if (!(await saveBeforeFileChange(record, deps, run))) return;
  await putBack(record, uninstall, reinstall, deps, run);
};

/**
 * Applies a plan to the active profile. Every file change is preceded by its
 * record reaching disk, so a crash at any point is repaired by planning again.
 * Errors thrown by `deps` propagate and leave that state behind.
 */
export async function executePlan(
  plan: ReconciliationPlan,
  deps: ExecutorDeps,
): Promise<ExecutionResult> {
  const run: Run = { halted: false, failed: false, released: new Set() };
  for (const action of plan) {
    switch (action.kind) {
      case "release": {
        const { memberId, heroKey, placedRemoteId } = action.record;
        const key = dismissedKey(memberId, heroKey, placedRemoteId);
        deps.dropRecord(action.record);
        deps.dismiss(key);
        run.released.add(key);
        break;
      }
      case "restore":
        await deps.fileUnit(() => restore(action, deps, run));
        break;
      case "download":
        await deps.download?.(action.mod);
        break;
      case "install":
        await deps.fileUnit(() => swap(action, deps, run));
        break;
      case "propose": {
        deps.notify(action);
        const accepted = deps.isAccepted(action.key);
        if (
          action.needsDownload &&
          (accepted || deps.downloadAhead(action.install.record.memberId))
        ) {
          await deps.download?.(action.install.mod);
        } else if (accepted) {
          await deps.fileUnit(() => swap(action.install, deps, run));
        }
        break;
      }
      case "skip":
        deps.notify(action);
        break;
      case "defer":
        break;
    }
  }
  return { halted: run.halted, failed: run.failed };
}
