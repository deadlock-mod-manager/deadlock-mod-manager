import type { LoadoutMod } from "@deadlock-mods/shared";
import { createLogger } from "@/lib/logger";
import { pendingRecord, type ProvenanceRecord } from "./provenance";
import { dismissedKey } from "./reconcile";
import type {
  InstallAction,
  ReconciliationPlan,
  RestoreAction,
} from "./reconcile.types";

const logger = createLogger("squad-reception");

/** Whether a mod can go on now without asking the user anything. */
export type Readiness = "ready" | "notYet" | "never";

/** The executor's only way to the files and the records. */
export interface ExecutorPort {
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
  /** Runs one swap or restore, so a launch can let the one in flight finish. */
  fileUnit: (unit: () => Promise<void>) => Promise<void>;
  /** Null while downloads wait for a later cycle, as during a launch. */
  download: ((mod: LoadoutMod) => Promise<void>) | null;
  saveRecord: (record: ProvenanceRecord) => void;
  dropRecord: (record: ProvenanceRecord) => void;
  /** Resolves true once every record saved so far is on disk. */
  persist: () => Promise<boolean>;
}

/** What happened to the squad's skins, for the caller to tell the user. */
export type ExecutionEvent =
  /** A friend's skin is on. */
  | { kind: "placed"; record: ProvenanceRecord }
  /** A friend's skin came off and the user's own skins are back. */
  | { kind: "restored"; record: ProvenanceRecord }
  /** The user put their own skin on since: the caller drops the record and dismisses the friend's skin. */
  | { kind: "released"; record: ProvenanceRecord }
  /** Coming off without the user: offered again, the friend's skin is asked again. */
  | { kind: "restoring"; record: ProvenanceRecord }
  /** The friend's skin cannot go on this session; planning counts it as dismissed. */
  | { kind: "failed"; install: InstallAction }
  /** The user's own skin cannot go back on without asking; its record stays for a later cycle. */
  | { kind: "ownSkinStuckOff"; remoteId: string };

export type ExecutionResult = {
  /** The game started, the profile changed or a record could not be saved: file changes wait for a later cycle. */
  halted: boolean;
  /** A swap failed and was undone; planning again picks what goes on instead. */
  failed: boolean;
  events: ExecutionEvent[];
};

type Run = ExecutionResult & {
  /** Released this run: the plan was made before their dismissal and may still offer them. */
  released: Set<string>;
};

const haltIfBlocked = async (
  deps: ExecutorPort,
  run: ExecutionResult,
): Promise<boolean> => {
  if (!run.halted && (await deps.canChangeFiles())) return false;
  run.halted = true;
  return true;
};

const mayStartSwap = async (
  deps: ExecutorPort,
  run: ExecutionResult,
): Promise<boolean> => {
  if (deps.stopped()) run.halted = true;
  return !(await haltIfBlocked(deps, run));
};

const saveBeforeFileChange = async (
  record: ProvenanceRecord,
  deps: ExecutorPort,
  run: ExecutionResult,
): Promise<boolean> => {
  deps.saveRecord(pendingRecord(record));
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
  deps: ExecutorPort,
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
  deps: ExecutorPort,
  run: Run,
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
      run.events.push({ kind: "ownSkinStuckOff", remoteId });
      stuckOff = true;
      continue;
    }
    if (readiness === "notYet" || !(await deps.install(remoteId))) {
      await haltIfBlocked(deps, run);
      return;
    }
  }
  if (stuckOff) return;
  deps.dropRecord(record);
  run.events.push({ kind: "restored", record });
};

const swap = async (
  install: InstallAction,
  deps: ExecutorPort,
  run: Run,
): Promise<void> => {
  const { mod, record, uninstall } = install;
  const key = dismissedKey(record.memberId, record.heroKey, mod.remoteId);
  if (run.released.has(key) || !(await mayStartSwap(deps, run))) return;
  const readiness = await deps.readiness(mod.remoteId, uninstall);
  if (readiness === "notYet") return;
  if (readiness === "never") {
    logger
      .withMetadata({ heroKey: record.heroKey, remoteId: mod.remoteId })
      .info("A squad skin cannot go on without asking, so it is left off");
    run.events.push({ kind: "failed", install });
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
    const placed: ProvenanceRecord = { ...record, state: "settled" };
    deps.saveRecord(placed);
    run.events.push({ kind: "placed", record: placed });
    return;
  }
  // Blocked by the game: planning again once it closes finishes or undoes the swap.
  if (await haltIfBlocked(deps, run)) return;
  logger
    .withMetadata({ heroKey: record.heroKey, remoteId: mod.remoteId })
    .warn("A squad skin failed to go on; putting the previous skin back");
  run.events.push({ kind: "failed", install });
  run.failed = true;
  await putBack(record, [mod.remoteId], record.displacedRemoteIds, deps, run);
};

const restore = async (
  { record, uninstall, reinstall }: RestoreAction,
  deps: ExecutorPort,
  run: Run,
): Promise<void> => {
  run.events.push({ kind: "restoring", record });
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
  deps: ExecutorPort,
): Promise<ExecutionResult> {
  const run: Run = {
    halted: false,
    failed: false,
    events: [],
    released: new Set(),
  };
  for (const action of plan) {
    switch (action.kind) {
      case "release": {
        const { memberId, heroKey, placedRemoteId } = action.record;
        run.released.add(dismissedKey(memberId, heroKey, placedRemoteId));
        run.events.push({ kind: "released", record: action.record });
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
      case "propose":
      case "skip":
      case "defer":
        break;
    }
  }
  return { halted: run.halted, failed: run.failed, events: run.events };
}
