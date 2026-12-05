import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";
import {
  type ExecFileSyncOptionsWithStringEncoding,
  execFileSync,
} from "node:child_process";
import {
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { gzipSync } from "node:zlib";
import { createMockLogger } from "@deadlock-mods/logging";
import { path7zzs } from "7zip-bin-full";
import type { ArchiveExtractor } from "@/services/archive";
import type { ExtractionBudget, ExtractionOptions } from "@/types/archive";

mock.module("@/lib/logger", () => ({ logger: createMockLogger() }));
mock.module("@/lib/env", () => ({ env: { NODE_ENV: "development" } }));

const { withExtractedVpks } = await import("@/lib/vpk-archive");
const { sevenZipExtractor } = await import("./7z-extractor");
const { ExtractionBudgetExceededError, ExtractionTimeLimitError } =
  await import("./extraction-budget");
const { WorkerExtractor } = await import("./extraction-worker");
const { rarExtractor } = await import("./rar-extractor");
const { zipExtractor } = await import("./zip-extractor");

const KIBIBYTE = 1024;
const MEBIBYTE = 1024 * KIBIBYTE;
const VPK_BYTES = 600 * KIBIBYTE;
const EXACT_FIT: ExtractionBudget = { maxBytes: 2 * VPK_BYTES, maxFiles: 2 };
const ROOMY_TIMEOUT_MS = 60_000;

interface ExtractedFile {
  path: string;
  size: number;
}

interface ArchiveFormat {
  format: string;
  extractor: ArchiveExtractor;
  archivePath: () => string;
}

const workDir = mkdtempSync(join(tmpdir(), "lockdex-extraction-budget-"));
const sourceDir = join(workDir, "source");

const sevenZip = (cwd: string, ...args: string[]) =>
  execFileSync(path7zzs, [...args, "-bso0", "-bsp0"], { cwd });

const vpksInto = (budget: ExtractionBudget): ExtractionOptions => ({
  targetDir: mkdtempSync(join(workDir, "out-")),
  fileExtensions: [".vpk"],
  budget,
  timeoutMs: ROOMY_TIMEOUT_MS,
});

const filesIn = (dir: string): ExtractedFile[] =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((path) => ({
      path: path.replaceAll("\\", "/"),
      stats: statSync(join(dir, path)),
    }))
    .filter(({ stats }) => stats.isFile())
    .map(({ path, stats }) => ({ path, size: stats.size }))
    .sort((a, b) => a.path.localeCompare(b.path, "en"));

const bytesIn = (dir: string): number =>
  filesIn(dir).reduce((bytes, file) => bytes + file.size, 0);

// Windows lets only administrators and Developer Mode users create symbolic links
const symlinksAreForbidden = (): boolean => {
  if (process.platform !== "win32") return false;
  try {
    symlinkSync("target", join(workDir, "symlink-probe"));
    return false;
  } catch {
    return true;
  }
};

// A busy machine's command lines together can pass execFileSync's default 1 MiB maxBuffer
const PROCESS_LIST_OPTIONS: ExecFileSyncOptionsWithStringEncoding = {
  encoding: "utf8",
  maxBuffer: 64 * MEBIBYTE,
};

const runningProcessesMentioning = (text: string): string[] =>
  (process.platform === "win32"
    ? execFileSync(
        "powershell",
        [
          "-NoProfile",
          "-Command",
          "(Get-CimInstance Win32_Process).CommandLine",
        ],
        PROCESS_LIST_OPTIONS,
      )
    : execFileSync("ps", ["-A", "-ww", "-o", "args="], PROCESS_LIST_OPTIONS)
  )
    .split("\n")
    .filter((commandLine) => commandLine.includes(text));

// Every archive holds a.vpk and Sub/B.VPK of VPK_BYTES each, plus readme.txt
const formats: ArchiveFormat[] = [
  {
    format: "zip",
    extractor: zipExtractor,
    archivePath: () => join(workDir, "two-vpks.zip"),
  },
  {
    format: "rar",
    extractor: rarExtractor,
    archivePath: () => join(import.meta.dir, "fixtures", "two-vpks.rar"),
  },
  {
    format: "7z",
    extractor: sevenZipExtractor,
    archivePath: () => join(workDir, "two-vpks.7z"),
  },
];

beforeAll(() => {
  mkdirSync(join(sourceDir, "Sub"), { recursive: true });
  writeFileSync(join(sourceDir, "a.vpk"), Buffer.alloc(VPK_BYTES));
  writeFileSync(join(sourceDir, "Sub", "B.VPK"), Buffer.alloc(VPK_BYTES));
  writeFileSync(join(sourceDir, "readme.txt"), "not a vpk\n");
  sevenZip(sourceDir, "a", "-tzip", join(workDir, "two-vpks.zip"), ".");
  sevenZip(sourceDir, "a", "-t7z", join(workDir, "two-vpks.7z"), ".");
});

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

describe.each(formats)(
  "$format extraction budget",
  ({ extractor, archivePath }) => {
    it("extracts the VPKs of an archive that exactly fits the budget", async () => {
      const options = vpksInto(EXACT_FIT);

      await extractor.extractAll(archivePath(), options);

      expect(filesIn(options.targetDir)).toEqual([
        { path: "a.vpk", size: VPK_BYTES },
        { path: "Sub/B.VPK", size: VPK_BYTES },
      ]);
    });

    it("rejects an archive over the byte budget and keeps the disk within it", async () => {
      const options = vpksInto({
        ...EXACT_FIT,
        maxBytes: EXACT_FIT.maxBytes - 1,
      });

      await expect(
        extractor.extractAll(archivePath(), options),
      ).rejects.toBeInstanceOf(ExtractionBudgetExceededError);

      expect(bytesIn(options.targetDir)).toBeLessThanOrEqual(
        options.budget.maxBytes,
      );
    });

    it("rejects an archive with more files than the budget", async () => {
      const options = vpksInto({ ...EXACT_FIT, maxFiles: 1 });

      await expect(
        extractor.extractAll(archivePath(), options),
      ).rejects.toBeInstanceOf(ExtractionBudgetExceededError);

      expect(filesIn(options.targetDir).length).toBeLessThanOrEqual(1);
    });
  },
);

describe("7z extraction beyond what a listing shows", () => {
  it("rejects a gzip that unpacks to more than its listing declares", async () => {
    const archivePath = join(workDir, "a.vpk.gz");
    sevenZip(sourceDir, "a", "-tgzip", archivePath, "a.vpk");
    // gzip ends with the unpacked size modulo 4 GiB, and that is all 7-Zip lists
    const archive = openSync(archivePath, "r+");
    writeSync(
      archive,
      Buffer.from([1, 0, 0, 0]),
      0,
      4,
      statSync(archivePath).size - 4,
    );
    closeSync(archive);

    await expect(
      sevenZipExtractor.extractAll(
        archivePath,
        vpksInto({ maxBytes: VPK_BYTES - 1, maxFiles: 1 }),
      ),
    ).rejects.toBeInstanceOf(ExtractionBudgetExceededError);
  });

  it.each(["7z", "tar"])(
    "does not count %s directories named like a VPK as files",
    async (format) => {
      const nestedDir = join(workDir, `nested-${format}`);
      mkdirSync(join(nestedDir, "assets.vpk"), { recursive: true });
      writeFileSync(
        join(nestedDir, "assets.vpk", "a.vpk"),
        Buffer.alloc(KIBIBYTE),
      );
      writeFileSync(
        join(nestedDir, "assets.vpk", "b.vpk"),
        Buffer.alloc(KIBIBYTE),
      );
      const archivePath = join(workDir, `nested.${format}`);
      sevenZip(nestedDir, "a", `-t${format}`, archivePath, ".");
      const options = vpksInto({ maxBytes: 2 * KIBIBYTE, maxFiles: 2 });

      await sevenZipExtractor.extractAll(archivePath, options);

      expect(filesIn(options.targetDir).length).toBe(2);
    },
  );

  it("stops the worker and its 7-Zip process once the time limit passes", async () => {
    // gzip members concatenate, so this unpacks 8 GiB for as long as it is left to run
    const member = gzipSync(Buffer.alloc(MEBIBYTE));
    const archivePath = join(workDir, "slow.vpk.gz");
    writeFileSync(
      archivePath,
      Buffer.concat(Array.from({ length: 8 * KIBIBYTE }, () => member)),
    );

    await expect(
      sevenZipExtractor.extractAll(archivePath, {
        ...vpksInto({ maxBytes: Number.MAX_SAFE_INTEGER, maxFiles: 1 }),
        timeoutMs: 200,
      }),
    ).rejects.toBeInstanceOf(ExtractionTimeLimitError);

    expect(runningProcessesMentioning(basename(workDir))).toEqual([]);
  });

  it("stops the processes of a worker that does not answer by the time limit", async () => {
    const unanswering = new WorkerExtractor(
      [".vpk"],
      new URL("./fixtures/unanswering-worker.ts", import.meta.url),
    );
    const options = { ...vpksInto(EXACT_FIT), timeoutMs: 0 };

    await expect(
      unanswering.extractAll(join(workDir, "unread.7z"), options),
    ).rejects.toBeInstanceOf(ExtractionTimeLimitError);

    expect(runningProcessesMentioning(basename(options.targetDir))).toEqual([]);
  });

  it.skipIf(symlinksAreForbidden())(
    "does not return a symbolic link named like a VPK",
    async () => {
      const linkedDir = join(workDir, "linked");
      mkdirSync(linkedDir);
      writeFileSync(join(linkedDir, "a.vpk"), Buffer.alloc(KIBIBYTE));
      symlinkSync("a.vpk", join(linkedDir, "l1.vpk"));
      const archivePath = join(workDir, "linked.7z");
      // -snl stores the link itself instead of a copy of the file it points at
      sevenZip(linkedDir, "a", "-t7z", "-snl", archivePath, ".");

      const sourcePaths = await withExtractedVpks(
        archivePath,
        basename(archivePath),
        async ({ vpks }) => vpks.map((vpk) => vpk.sourcePath),
      );

      expect(sourcePaths).toEqual(["a.vpk"]);
    },
  );
});
