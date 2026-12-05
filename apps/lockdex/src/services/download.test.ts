import { afterAll, describe, expect, it, mock } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMockLogger } from "@deadlock-mods/logging";
import { PermanentIngestionError } from "@/lib/errors";

mock.module("@/lib/logger", () => ({ logger: createMockLogger() }));

const { downloadService } = await import("./download");

const workDir = mkdtempSync(join(tmpdir(), "lockdex-download-"));
const listedBytes = Buffer.from("listed artifact");
const listedSha256 = createHash("sha256").update(listedBytes).digest("hex");

const download = (served: Buffer) =>
  downloadService.downloadFile("https://example.com/mod.zip", {
    tempDir: mkdtempSync(join(workDir, "dl-")),
    retryAttempts: 1,
    open: async () => new Response(served),
    sha256: listedSha256,
  });

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

describe("downloadFile with a listed SHA-256", () => {
  it("keeps bytes that match the digest", async () => {
    const result = await download(listedBytes);
    expect(readFileSync(result.filePath)).toEqual(listedBytes);
    await result.cleanup();
  });

  it("rejects other bytes as permanent", async () => {
    await expect(download(Buffer.from("other bytes"))).rejects.toBeInstanceOf(
      PermanentIngestionError,
    );
  });
});
