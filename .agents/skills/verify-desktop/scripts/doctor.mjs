// Read-only health check for the Deadlock Mod Manager dev instance that
// verify-desktop drives. Exits 0 only when the instance is worth driving.
// Usage: node .agents/skills/verify-desktop/scripts/doctor.mjs
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const TIMEOUT_MS = 5000;
let failures = 0;

const report = (label, ok, detail) => {
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}: ${detail}`);
  if (!ok) failures += 1;
};

const status = (url) =>
  fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) }).then(
    (response) => String(response.status),
    () => "nothing",
  );

const hasDevTarget = async () => {
  const targets = await fetch("http://127.0.0.1:9223/json/list", {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: "error",
  }).then((response) => response.json());
  return Array.isArray(targets) && targets.some(
    (target) => target?.type === "page" &&
      typeof target.url === "string" &&
      target.url.startsWith("http://localhost:1420/") &&
      typeof target.webSocketDebuggerUrl === "string",
  );
};

const apiUrl = async () => {
  const env = await readFile(join(root, ".env"), "utf8").catch(() => "");
  const value = env
    .split(/\r?\n/)
    .filter((line) => line.startsWith("VITE_API_URL="))
    .at(-1)
    ?.slice("VITE_API_URL=".length)
    .replaceAll('"', "");
  return value || "https://api.deadlockmods.app";
};

const vite = await status("http://localhost:1420");
report(
  "vite",
  vite === "200",
  vite === "200"
    ? "http://localhost:1420 answers 200"
    : `http://localhost:1420 answered '${vite}'; ask the user to run 'pnpm desktop:dev:cdp'`,
);

const ready = await hasDevTarget().catch(() => false);
report(
  "cdp",
  ready,
  ready
    ? "127.0.0.1:9223 exposes the desktop dev page"
    : "No dev page on 127.0.0.1:9223. Ask the user to run pnpm desktop:dev:cdp",
);

const api = await apiUrl();
const health = await status(`${api}/health/live`);
report(
  "api",
  health === "200",
  health === "200"
    ? `${api}/health/live answers 200`
    : `${api}/health/live answered '${health}'; for a localhost URL ask the user to run 'pnpm api:dev'`,
);

// The log file spans many runs, so it is reported for evidence, not gated on.
const localAppData =
  process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local");
console.log(
  `info  log: ${join(localAppData, "dev.stormix.deadlock-mod-manager", "logs", "deadlock-mod-manager.log")}`,
);

console.log(
  failures === 0
    ? "doctor: ready to drive"
    : `doctor: ${failures} check(s) failed; do not attach Playwright`,
);
process.exit(failures);
