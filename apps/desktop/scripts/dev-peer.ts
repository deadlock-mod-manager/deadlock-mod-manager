// Runs a second debug instance beside instance A. See "Running two instances"
// in apps/docs/content/docs/developer-docs/development-setup.mdx.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";

const DESKTOP_DIR = resolve(import.meta.dirname, "..");
const DEBUG_DIR = join(DESKTOP_DIR, "target", "debug");
const EXE_NAME = "deadlock-mod-manager.exe";
const VITE_URL = "http://localhost:1420";
const PRIMARY_CDP_PORT = 9223;
const PRIMARY_START_TIMEOUT_MS = 30 * 60 * 1000;
const POLL_INTERVAL_MS = 2000;
// Build artifacts beside the exe that the app never loads.
const SKIPPED_ENTRIES = new Set([
  "build",
  "deps",
  "examples",
  "CMakeLists.txt",
  "CREDITS.html",
  "archive.json",
]);
const SKIPPED_EXTENSIONS = /\.(d|exp|lib|rlib)$/;

const { values: options } = parseArgs({
  options: {
    pair: { type: "boolean", default: false },
    name: { type: "string", default: "b" },
    "cdp-port": { type: "string", default: "9224" },
    game: { type: "string" },
  },
});

let primary: ChildProcess | undefined;
let peer: ChildProcess | undefined;

function fail(message: string): never {
  console.error(`[dev-peer] ${message}`);
  stopAll();
  process.exit(1);
}

const log = (message: string) => console.log(`[dev-peer] ${message}`);

const name = options.name;
if (!/^[a-z0-9]{1,32}$/.test(name)) {
  fail("--name must be 1-32 lowercase letters or digits");
}
const cdpPort = Number(options["cdp-port"]);
if (!Number.isInteger(cdpPort) || cdpPort < 1024 || cdpPort > 65535) {
  fail("--cdp-port must be a port between 1024 and 65535");
}
if (cdpPort === PRIMARY_CDP_PORT) {
  fail(`--cdp-port ${PRIMARY_CDP_PORT} belongs to instance A`);
}
if (process.platform !== "win32") {
  fail("the dev peer harness only supports Windows");
}

const TauriConfig = z.object({ identifier: z.string() });
// The persisted Zustand store keeps each slice as a JSON string.
const StateFile = z.object({ "local-config": z.string().optional() });
const PersistedLocalConfig = z.object({
  state: z.object({ gamePath: z.string().optional() }),
});

const readJson = <T>(path: string, schema: z.ZodType<T>): T =>
  schema.parse(JSON.parse(readFileSync(path, "utf8")));

const appIdentifier = (): string =>
  readJson(join(DESKTOP_DIR, "src-tauri", "tauri.conf.json"), TauriConfig)
    .identifier;

const requireEnv = (variable: string): string =>
  process.env[variable] ?? fail(`${variable} is not set`);

const identifier = appIdentifier();
const peerIdentifier = `${identifier}.dev-peer-${name}`;
const peerLocalData = join(requireEnv("LOCALAPPDATA"), peerIdentifier);
const peerRoaming = join(requireEnv("APPDATA"), peerIdentifier);
const peerGameRoot = join(peerLocalData, "fake-deadlock");
const peerBinDir = join(DESKTOP_DIR, "target", `dev-peer-${name}`);

const gameinfoOf = (gameRoot: string) =>
  join(gameRoot, "game", "citadel", "gameinfo.gi");

const primaryGamePath = (): string | undefined => {
  const statePath = join(requireEnv("APPDATA"), identifier, "state.json");
  if (!existsSync(statePath)) return undefined;
  const localConfig = readJson(statePath, StateFile)["local-config"];
  if (localConfig === undefined) return undefined;
  const { gamePath } = PersistedLocalConfig.parse(
    JSON.parse(localConfig),
  ).state;
  return gamePath || undefined;
};

// Killing only pnpm's shell would leave tauri dev, Vite and the app running.
function killTree(child: ChildProcess | undefined) {
  if (child?.pid === undefined || child.exitCode !== null) return;
  spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
    stdio: "ignore",
  });
}

function stopAll() {
  killTree(peer);
  killTree(primary);
}

// The peer gets its own Deadlock folder with only gameinfo.gi, so its mods,
// profiles and Squads overlays never touch the real install instance A uses.
const prepareGameRoot = () => {
  const gameinfo = gameinfoOf(peerGameRoot);
  if (existsSync(gameinfo)) return;
  const source = options.game ?? primaryGamePath();
  if (!source || !existsSync(gameinfoOf(source))) {
    fail(
      "cannot find the Deadlock install to copy gameinfo.gi from. Set the game path in instance A once, or pass --game <deadlock folder>",
    );
  }
  mkdirSync(join(peerGameRoot, "game", "citadel", "addons"), {
    recursive: true,
  });
  // A's backup is the file before DMM added A's mounts; B adds its own.
  const original = `${gameinfoOf(source)}.bak`;
  copyFileSync(existsSync(original) ? original : gameinfoOf(source), gameinfo);
  log(`created the peer game folder at ${peerGameRoot}`);
};

const isStale = (source: string, target: string) => {
  if (!existsSync(target)) return true;
  const from = statSync(source);
  const to = statSync(target);
  return from.size !== to.size || from.mtimeMs > to.mtimeMs;
};

const copyTree = (from: string, to: string) => {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (SKIPPED_ENTRIES.has(entry.name) || entry.name.startsWith(".")) continue;
    if (
      entry.name.startsWith("incremental") ||
      SKIPPED_EXTENSIONS.test(entry.name)
    ) {
      continue;
    }
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) {
      copyTree(source, target);
    } else if (entry.isFile() && isStale(source, target)) {
      copyFileSync(source, target);
    }
  }
};

// Running the peer from target/debug would lock the exe and stop instance A's
// tauri dev from rebuilding it.
const copyBuild = () => {
  if (!existsSync(join(DEBUG_DIR, EXE_NAME))) {
    fail(
      `no debug build at ${DEBUG_DIR}. Start instance A with pnpm dev first`,
    );
  }
  try {
    copyTree(DEBUG_DIR, peerBinDir);
  } catch (error) {
    fail(
      `could not copy the debug build to ${peerBinDir} (is peer ${name} already running?): ${String(error)}`,
    );
  }
};

const responds = async (url: string) => {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
    return response.ok;
  } catch {
    return false;
  }
};

// Instance A's exit handler ends this process, so only the deadline needs a check.
const waitForPrimary = async () => {
  const deadline = Date.now() + PRIMARY_START_TIMEOUT_MS;
  while (
    !(await responds(`http://127.0.0.1:${PRIMARY_CDP_PORT}/json/version`))
  ) {
    if (Date.now() > deadline)
      fail("timed out waiting for instance A to start");
    await new Promise((done) => setTimeout(done, POLL_INTERVAL_MS));
  }
};

const launchPeer = (): ChildProcess => {
  copyBuild();
  prepareGameRoot();
  const environment = { ...process.env };
  delete environment.DMM_E2E_CONFIG;
  log(
    `starting peer ${name}: CDP http://127.0.0.1:${cdpPort}, data in ${peerRoaming} and ${peerLocalData}`,
  );
  return spawn(join(peerBinDir, EXE_NAME), [], {
    cwd: join(DESKTOP_DIR, "src-tauri"),
    stdio: "inherit",
    env: {
      ...environment,
      DMM_DEV_PEER: name,
      DMM_DEV_PEER_GAME: peerGameRoot,
      DMM_DEV_CDP_PORT: String(cdpPort),
    },
  });
};

const main = async () => {
  if (!options.pair) {
    if (!(await responds(VITE_URL))) {
      fail(`instance A's Vite server is not running at ${VITE_URL}`);
    }
    peer = launchPeer();
    peer.on("exit", (code) => process.exit(code ?? 0));
    return;
  }

  const started = spawn("pnpm", ["--workspace-root", "desktop:dev"], {
    cwd: DESKTOP_DIR,
    stdio: "inherit",
    shell: true,
  });
  primary = started;
  process.on("SIGINT", stopAll);
  process.on("SIGTERM", stopAll);
  started.on("exit", (code) => {
    killTree(peer);
    process.exit(code ?? 0);
  });

  await waitForPrimary();
  peer = launchPeer();
  peer.on("exit", (code) => {
    log(
      `peer ${name} exited (${code ?? "signal"}). Instance A keeps running; relaunch it with pnpm desktop:dev:peer`,
    );
  });
};

await main().catch((error: Error) => fail(error.message));
