import { spawn } from "node:child_process";
import path from "node:path";
import { filesystemPaths } from "./filesystem-oracle";

// The worker owns stdin. EOF releases the lock even if the worker exits mid-test.
const lockScript = `
$ErrorActionPreference = "Stop"
$stream = [IO.File]::Open($env:DMM_E2E_LOCK_TARGET, "Open", "ReadWrite", "None")
try {
  [Console]::OpenStandardOutput().WriteByte(1)
  [void][Console]::OpenStandardInput().ReadByte()
} finally {
  $stream.Dispose()
}
`;

export const holdVpkLock = async (
  world: string,
  filePath?: string,
): Promise<() => Promise<void>> => {
  if (process.platform !== "win32")
    throw new Error("The lock scenario requires Windows");
  const { alpha, citadel } = await filesystemPaths(world);
  const target = path.resolve(filePath ?? path.join(alpha, "pak03_dir.vpk"));
  const relative = path.relative(citadel, target);
  if (relative.startsWith("..") || path.isAbsolute(relative))
    throw new Error("The lock target must stay inside the owned game folder");
  const child = spawn(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", lockScript],
    {
      windowsHide: true,
      env: { ...process.env, DMM_E2E_LOCK_TARGET: target },
      stdio: "pipe",
    },
  );
  let stderr = "";
  child.stderr.on("data", (data: Buffer) => {
    stderr += data.toString();
  });
  const closed = new Promise<number | null>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  const failure = (code: number | null) =>
    new Error(`Windows lock exited: ${code}\n${stderr.trim()}`);
  const release = async () => {
    child.stdin.end();
    const code = await closed;
    if (code !== 0) throw failure(code);
  };

  // WDIO and its supervisor bound the whole operation, including cold startup.
  const ready = await Promise.race([
    new Promise<Buffer>((resolve) => child.stdout.once("data", resolve)),
    closed,
  ]);
  if (!Buffer.isBuffer(ready)) throw failure(ready);
  if (ready[0] !== 1) {
    await release();
    throw new Error("Unexpected Windows lock readiness response");
  }
  return release;
};
