import type { LoadoutMod, ModDto } from "@deadlock-mods/shared";
import { isDownloadInProgress } from "@/lib/download/status";
import { createLogger } from "@/lib/logger";
import type { LaunchMissingSkins } from "@/lib/store/slices/sync-server";
import { type ModDownloadItem, ModStatus } from "@/types/mods";
import { filesToDownload } from "./reception-input";
import type { ReconciliationPlan } from "./reconcile.types";

const logger = createLogger("squad-reception");

export type AwaitingDownload = {
  memberId: string;
  heroKey: string;
  mod: LoadoutMod;
};

/**
 * Skins the plan puts on once downloaded. Only auto members' picks that passed
 * every filter get a download action; ask members' proposals never do.
 */
export const skinsAwaitingDownload = (
  plan: ReconciliationPlan,
): AwaitingDownload[] => {
  const installs = new Map(
    plan.flatMap((action) =>
      action.kind === "install" ? [[action.mod.remoteId, action.record]] : [],
    ),
  );
  return plan.flatMap((action) => {
    if (action.kind !== "download") return [];
    const record = installs.get(action.mod.remoteId);
    return record
      ? [
          {
            memberId: record.memberId,
            heroKey: record.heroKey,
            mod: action.mod,
          },
        ]
      : [];
  });
};

export type LaunchMissingAction = "launch" | "ask" | "download";

export const launchMissingAction = (
  missingCount: number,
  setting: LaunchMissingSkins,
): LaunchMissingAction => {
  if (missingCount === 0 || setting === "skip") return "launch";
  return setting;
};

type SkinRef = {
  memberId: string;
  memberName: string;
  mod: LoadoutMod;
  listed: Pick<ModDto, "name">;
};

export type WithFiles<T> = T & {
  files: ModDownloadItem[];
  allFiles: ModDownloadItem[];
};

type ResolveDeps = {
  fetchDownloads: (remoteId: string) => Promise<ModDownloadItem[]>;
  needsFileChoice: (
    remoteId: string,
    modName: string,
    selectedFiles: readonly string[] | undefined,
  ) => void;
  filesFound: (remoteId: string) => void;
  timeoutMs: number;
};

const within = <T>(work: Promise<T>, ms: number): Promise<T | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work,
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};

/**
 * The files each skin would download; a skin whose files cannot be had is left
 * out. `unlisted` counts those whose files could not be listed in time.
 */
export const resolveMissingSkins = async <T extends SkinRef>(
  skins: readonly T[],
  { fetchDownloads, needsFileChoice, filesFound, timeoutMs }: ResolveDeps,
): Promise<{ skins: WithFiles<T>[]; unlisted: number }> => {
  let unlisted = 0;
  const resolved = await Promise.all(
    skins.map(async (skin): Promise<WithFiles<T> | null> => {
      const { remoteId } = skin.mod;
      const allFiles = await within(fetchDownloads(remoteId), timeoutMs).catch(
        (error) => {
          logger
            .withMetadata({ remoteId })
            .withError(error)
            .warn("Could not list a squad skin's files before launch");
          return null;
        },
      );
      if (allFiles === null) {
        unlisted += 1;
        return null;
      }
      const files = filesToDownload(allFiles, skin.mod.selectedFiles);
      if (files.length === 0) {
        needsFileChoice(remoteId, skin.listed.name, skin.mod.selectedFiles);
        return null;
      }
      filesFound(remoteId);
      return { ...skin, files, allFiles };
    }),
  );
  return { skins: resolved.filter((skin) => skin !== null), unlisted };
};

export type MissingSkinsGroup = {
  memberId: string;
  memberName: string;
  modNames: string[];
  /** Zero when the catalog gives no sizes. */
  bytes: number;
};

export const groupByMember = (
  skins: readonly WithFiles<SkinRef>[],
): MissingSkinsGroup[] => {
  const groups = new Map<string, MissingSkinsGroup>();
  for (const skin of skins) {
    const group = groups.get(skin.memberId) ?? {
      memberId: skin.memberId,
      memberName: skin.memberName,
      modNames: [],
      bytes: 0,
    };
    group.modNames.push(skin.listed.name);
    group.bytes += skin.files.reduce((total, file) => total + file.size, 0);
    groups.set(skin.memberId, group);
  }
  return [...groups.values()];
};

const DONE_STATUSES: ReadonlySet<ModStatus> = new Set([
  ModStatus.Downloaded,
  ModStatus.Installed,
  ModStatus.FailedToInstall,
]);
/** Nothing resumes a paused download, so the launch neither offers nor waits for it. */
const DOWNLOADING_STATUSES: ReadonlySet<ModStatus> = new Set([
  ModStatus.Downloading,
  ModStatus.Extracting,
]);

/** A cancelled or failed download leaves the mod in the library, so the launch downloads it again. */
export const awaitsDownload = (status: ModStatus | undefined): boolean =>
  status === undefined || status === ModStatus.FailedToDownload;

export const offeredAtLaunch = (status: ModStatus | undefined): boolean =>
  awaitsDownload(status) ||
  (status !== undefined && DOWNLOADING_STATUSES.has(status));

type DownloadControl = {
  cancel: (remoteId: string) => Promise<void>;
  statusOf: (remoteId: string) => ModStatus | undefined;
};

type DownloadDeps<T> = DownloadControl & {
  /** Starts the download and marks the mod downloading at once, so the wait sees it. */
  queue: (skin: T) => void;
  /** Calls back on every change that can settle a download or cancel the launch. */
  subscribe: (onChange: () => void) => () => void;
  cancelled: () => boolean;
  onProgress: (done: number, total: number) => void;
  deadline: AbortSignal;
};

export type DownloadOutcome = {
  downloaded: number;
  missed: number;
  cancelled: boolean;
};

const cancelRunning = (
  remoteIds: readonly string[],
  { statusOf, cancel }: DownloadControl,
) =>
  Promise.all(
    remoteIds.map(async (remoteId) => {
      const status = statusOf(remoteId);
      if (!status || !isDownloadInProgress(status)) return;
      try {
        await cancel(remoteId);
      } catch (error) {
        logger
          .withMetadata({ remoteId })
          .withError(error)
          .warn("Could not cancel a squad skin download");
      }
    }),
  );

/**
 * Queues every skin still to download and waits until each one is downloaded
 * or failed, the deadline passes, or the launch is cancelled. A cancel stops
 * the downloads this call started that are still running.
 */
export const downloadMissingSkins = async <T extends SkinRef>(
  skins: readonly T[],
  deps: DownloadDeps<T>,
): Promise<DownloadOutcome> => {
  const queued: string[] = [];
  for (const skin of skins) {
    if (!awaitsDownload(deps.statusOf(skin.mod.remoteId))) continue;
    try {
      deps.queue(skin);
      queued.push(skin.mod.remoteId);
    } catch (error) {
      logger
        .withMetadata({ remoteId: skin.mod.remoteId })
        .withError(error)
        .warn("Could not start a squad skin download before launch");
    }
  }
  const remoteIds = skins.map((skin) => skin.mod.remoteId);
  const statuses = () => remoteIds.map((remoteId) => deps.statusOf(remoteId));
  const countDone = () =>
    statuses().filter((status) => status && DONE_STATUSES.has(status)).length;

  const finished = () =>
    deps.cancelled() ||
    deps.deadline.aborted ||
    statuses().every((status) => !status || !DOWNLOADING_STATUSES.has(status));

  await new Promise<void>((resolve) => {
    const stops: Array<() => void> = [];
    let reported = -1;
    const check = () => {
      if (!finished()) {
        // Reporting progress notifies the subscription that calls `check`.
        const done = countDone();
        if (done !== reported) {
          reported = done;
          deps.onProgress(done, remoteIds.length);
        }
        return;
      }
      for (const stop of stops) stop();
      resolve();
    };
    stops.push(deps.subscribe(check), () =>
      deps.deadline.removeEventListener("abort", check),
    );
    deps.deadline.addEventListener("abort", check);
    check();
  });

  const cancelled = deps.cancelled();
  if (cancelled) await cancelRunning(queued, deps);
  const downloaded = countDone();
  return { downloaded, missed: remoteIds.length - downloaded, cancelled };
};
