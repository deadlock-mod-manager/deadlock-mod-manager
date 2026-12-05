import {
  type ChildProcess,
  type ChildProcessByStdio,
  spawn,
} from "node:child_process";
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { path7zzs } from "7zip-bin-full";
import type {
  ExtractionBudget,
  ExtractionWorkerRequest,
  ExtractionWorkerResponse,
} from "../../types/archive";
import {
  ExtractionBudgetMeter,
  reportChildProcess,
  serveExtraction,
} from "./extraction-budget";

const STDERR_TAIL_LENGTH = 1024;
const LISTING_LINE_PREFIX_LENGTH = 64;
const MIN_DISK_SWEEP_INTERVAL_MS = 50;
// A sweep of many files takes longer than the minimum interval, and back-to-back sweeps would compete with 7-Zip
const DISK_SWEEP_PAUSE_FACTOR = 4;
const LINE_BREAK = /\r?\n/;
const ENTRY_PATH_PREFIX = "Path = ";
const ENTRY_SIZE = /^Size = (\d+)$/;
// 7z archives mark a directory only in its attributes, zip and tar also as a folder
const DIRECTORY_ENTRY = /^(?:Folder = \+$|Attributes = \S*D)/;

interface ProcessExit {
  code: number | null;
  stderr: string;
}

const timeLimitAt = (deadline: number): AbortSignal => {
  const remainingMs = deadline - Date.now();
  return remainingMs > 0
    ? AbortSignal.timeout(remainingMs)
    : AbortSignal.abort();
};

const superviseChild = (child: ChildProcess, timeLimit: AbortSignal): void => {
  reportChildProcess(child);
  const kill = () => child.kill("SIGKILL");
  if (timeLimit.aborted) kill();
  else timeLimit.addEventListener("abort", kill, { once: true });
};

const exitOf = (
  child: ChildProcessByStdio<null, Readable | null, Readable>,
): Promise<ProcessExit> =>
  new Promise((resolve) => {
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-STDERR_TAIL_LENGTH);
    });
    child.once("error", (error) => {
      resolve({ code: null, stderr: error.message });
    });
    child.once("close", (code) => {
      resolve({ code, stderr: stderr.trim() });
    });
  });

/** Yields each line cut to what the listing parser reads, so an entry name cannot grow the buffer. */
async function* linePrefixesOf(
  chunks: AsyncIterable<string>,
): AsyncGenerator<string> {
  let pending = "";
  for await (const chunk of chunks) {
    const lines = (pending + chunk).split(LINE_BREAK);
    pending = (lines.pop() ?? "").slice(0, LISTING_LINE_PREFIX_LENGTH);
    yield* lines;
  }
  yield pending;
}

const selectionArgs = ({
  archivePath,
  fileExtensions,
}: ExtractionWorkerRequest): string[] => {
  const filters = fileExtensions?.map((ext) => `*${ext}`) ?? [];
  // -ssc- matches the filters case-insensitively, -r applies them in subfolders
  return [
    "-ssc-",
    ...(filters.length > 0 ? ["-r"] : []),
    "--",
    archivePath,
    ...filters,
  ];
};

const listWithinBudget = async (
  selection: string[],
  budget: ExtractionBudget,
  timeLimit: AbortSignal,
): Promise<ProcessExit> => {
  const listed = new ExtractionBudgetMeter(budget);
  const child = spawn(path7zzs, ["l", "-slt", "-ba", ...selection], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  superviseChild(child, timeLimit);
  const exit = exitOf(child);

  // A filter like *.vpk also lists matching directories, which extract to no file
  let entryIsFile = false;
  const countEntry = () => {
    if (entryIsFile) listed.addFile();
  };
  try {
    for await (const line of linePrefixesOf(child.stdout.setEncoding("utf8"))) {
      if (line.startsWith(ENTRY_PATH_PREFIX)) {
        countEntry();
        entryIsFile = true;
        continue;
      }
      if (DIRECTORY_ENTRY.test(line)) {
        entryIsFile = false;
        continue;
      }
      const size = ENTRY_SIZE.exec(line);
      if (size) listed.addBytes(Number(size[1]));
    }
    countEntry();
  } catch (error) {
    child.kill("SIGKILL");
    await exit;
    throw error;
  }
  return exit;
};

const checkDiskWithinBudget = async (
  targetDir: string,
  budget: ExtractionBudget,
): Promise<void> => {
  const onDisk = new ExtractionBudgetMeter(budget);
  for (const path of await readdir(targetDir, { recursive: true })) {
    // 7-Zip may still be running, so a path can be gone again before it is measured
    const stats = await lstat(join(targetDir, path)).catch(() => null);
    if (stats?.isFile()) {
      onDisk.addFile();
      onDisk.addBytes(stats.size);
    }
  }
};

/**
 * A listing can understate what extraction writes (gzip stores its size
 * modulo 4 GiB, bzip2 stores none), so the files on disk are measured while
 * 7-Zip runs and it is killed once they pass the budget.
 */
const extractWithinBudget = async (
  selection: string[],
  { targetDir, budget }: ExtractionWorkerRequest,
  timeLimit: AbortSignal,
): Promise<ProcessExit> => {
  // -snl- skips symbolic links instead of creating them
  const child = spawn(
    path7zzs,
    ["x", "-y", "-snl-", "-bso0", "-bsp0", `-o${targetDir}`, ...selection],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  superviseChild(child, timeLimit);
  const exit = exitOf(child);

  try {
    for (;;) {
      const sweepStartedAt = performance.now();
      await checkDiskWithinBudget(targetDir, budget);
      const pauseMs = Math.max(
        MIN_DISK_SWEEP_INTERVAL_MS,
        DISK_SWEEP_PAUSE_FACTOR * (performance.now() - sweepStartedAt),
      );
      const exited = await Promise.race([exit, sleep(pauseMs, null)]);
      if (exited) return exited;
    }
  } catch (error) {
    child.kill("SIGKILL");
    await exit;
    throw error;
  }
};

serveExtraction(async (request) => {
  const timeLimit = timeLimitAt(request.deadline);
  const selection = selectionArgs(request);
  const failed = (
    phase: string,
    { stderr }: ProcessExit,
  ): ExtractionWorkerResponse => ({
    ok: false,
    error: timeLimit.aborted
      ? `7z ${phase} passed its time limit of ${request.timeoutMs} ms`
      : `7z ${phase} failed: ${stderr}`,
    failure: timeLimit.aborted ? "timeLimit" : "error",
  });

  const listing = await listWithinBudget(selection, request.budget, timeLimit);
  if (listing.code !== 0) return failed("listing", listing);

  const extraction = await extractWithinBudget(selection, request, timeLimit);
  await checkDiskWithinBudget(request.targetDir, request.budget);
  if (extraction.code !== 0) return failed("extraction", extraction);

  return { ok: true, result: { errors: [] } };
});
