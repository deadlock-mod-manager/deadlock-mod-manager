import { randomUUID } from "node:crypto";
import { mkdir, symlink, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { runCefPhase } from "./cef";
import {
  scenarioPhases,
  scenarioTimeoutMs,
  scenarios,
  verifyPhase,
  type ScenarioId,
} from "./scenarios";
import { seedPendingLocalName } from "./local-mod-recovery-fixture";
import { captureEvidence } from "./evidence";
import { startFilesystemJournal } from "./filesystem-journal";
import {
  startFixtureServer,
  type FixtureRequest,
  type FixtureRoute,
} from "./fixture-server";
import {
  collectFileInventory,
  createWorld,
  removeOwnedWorld,
  REPOSITORY_ROOT,
} from "./world";

const desktopRoot = path.join(REPOSITORY_ROOT, "apps", "desktop");
export const defaultBinaryPath = path.join(
  desktopRoot,
  "target",
  "debug",
  process.platform === "win32"
    ? "deadlock-mod-manager.exe"
    : "deadlock-mod-manager",
);

type RunOptions = {
  runId: string;
  caseId: ScenarioId;
  attempt: number;
  binaryPath?: string;
  retainPassedWorld?: boolean;
  intentionalTimeout?: boolean;
  allowNativeInput?: boolean;
  fixtureRoutes?: readonly FixtureRoute[];
  runPhase?: (
    environment: NodeJS.ProcessEnv,
    outputPath: string,
  ) => Promise<{ exitCode: number; output: string }>;
};

export type RunResult = {
  passed: boolean;
  expectedFailureObserved: boolean;
  exitCode: number;
  worldDirectory: string;
  elapsedMs: number;
  unexpectedRequests: string[];
};

const describeRequests = (requests: readonly FixtureRequest[]): string[] =>
  requests.map((request) =>
    request.method === "CONNECT"
      ? `CONNECT ${String(request.headers.host)}`
      : `${request.method} ${request.url}`,
  );

// A CI run recorded an fs error whose stack had no message, so the path of
// the missing file never reached result.json.
const describeError = (error: Error) =>
  error.stack?.includes(error.message)
    ? error.stack
    : `${error.message}\n${error.stack ?? ""}`;

const startupFixtureRoutes: readonly FixtureRoute[] = [
  {
    method: "POST",
    path: "/chromium/components",
    status: 204,
    body: "",
  },
  {
    method: "GET",
    path: "/",
    status: 200,
    body: '{"status":"ok","db":{"alive":true},"redis":{"alive":true,"configured":false},"version":"e2e","spec":"e2e"}',
  },
  { method: "GET", path: "/api/v2/feature-flags", status: 200, body: "[]" },
  { method: "GET", path: "/api/v2/announcements", status: 200, body: "[]" },
  {
    method: "GET",
    path: "/ISteamNews/GetNewsForApp/v2/",
    status: 200,
    body: '{"appnews":{"newsitems":[]}}',
  },
  {
    method: "GET",
    path: "/repos/deadlock-mod-manager/deadlock-mod-manager/contributors",
    status: 200,
    body: "[]",
  },
  { method: "GET", path: "/custom-settings", status: 200, body: "[]" },
  {
    method: "GET",
    path: "/v1/assets/heroes",
    query: { only_active: "true" },
    status: 200,
    body: "[]",
  },
  {
    method: "GET",
    path: "/api/v2/relays/health",
    status: 200,
    body: '{"relays":[]}',
  },
  { method: "GET", path: "/health", status: 200, body: '{"status":"ok"}' },
  {
    method: "GET",
    path: "/api/v2/policy-manifest",
    status: 200,
    body: '{"version":1,"revision":0,"generatedAt":"1970-01-01T00:00:00Z","rules":[]}',
  },
  // A failed refresh keeps the bundled performance catalog.
  { method: "GET", path: "/api/v2/perf-catalog", status: 404, body: "" },
  // Every full catalog sync walks the category tree first; an empty root ends the walk.
  ...["Mod", "Sound", "Wip"].map(
    (model): FixtureRoute => ({
      method: "GET",
      path: `/apiv11/${model}/Categories`,
      status: 200,
      body: "[]",
    }),
  ),
  {
    method: "GET",
    path: "/apiv11/Mod/Index",
    status: 200,
    body: '{"_aMetadata":{"_nRecordCount":0,"_nPerpage":50,"_bIsComplete":true},"_aRecords":[]}',
  },
  {
    method: "GET",
    path: "/apiv11/Sound/Index",
    status: 200,
    body: '{"_aMetadata":{"_nRecordCount":0,"_nPerpage":50,"_bIsComplete":true},"_aRecords":[]}',
  },
  {
    method: "GET",
    path: "/apiv11/Collection/Index",
    status: 200,
    body: '{"_aMetadata":{"_nRecordCount":0,"_nPerpage":50,"_bIsComplete":true},"_aRecords":[]}',
  },
  {
    method: "GET",
    path: "/apiv11/Wip/Index",
    status: 200,
    body: '{"_aMetadata":{"_nRecordCount":0,"_nPerpage":50,"_bIsComplete":true},"_aRecords":[]}',
  },
  // Catalog sync also fetches each submission type's category tree.
  {
    method: "GET",
    path: "/apiv11/Mod/Categories",
    query: { _idGameRow: "20948" },
    status: 200,
    body: "[]",
  },
  {
    method: "GET",
    path: "/apiv11/Sound/Categories",
    query: { _idGameRow: "20948" },
    status: 200,
    body: "[]",
  },
  {
    method: "GET",
    path: "/apiv11/Wip/Categories",
    query: { _idGameRow: "20948" },
    status: 200,
    body: "[]",
  },
  {
    method: "GET",
    path: "/apiv11/Collection/Index",
    status: 200,
    body: '{"_aMetadata":{"_nRecordCount":0,"_nPerpage":50,"_bIsComplete":true},"_aRecords":[]}',
  },
];

export const runE2eWorld = async (options: RunOptions): Promise<RunResult> => {
  if (scenarios[options.caseId].nativeInput && !options.allowNativeInput)
    throw new Error(
      `${options.caseId} controls the desktop. Run with --allow-native-input only when the desktop is available for testing.`,
    );
  const startedAt = Date.now();
  let fixtureServer: Awaited<ReturnType<typeof startFixtureServer>> | undefined;
  let world: Awaited<ReturnType<typeof createWorld>> | undefined;
  let filesystemJournal: ReturnType<typeof startFilesystemJournal> | undefined;
  let temporaryAlias: string | undefined;
  let resourcesClosed = false;
  const closeResources = async (): Promise<void> => {
    if (resourcesClosed) return;
    resourcesClosed = true;
    const results = await Promise.allSettled([
      ...(temporaryAlias && world
        ? [
            unlink(temporaryAlias),
            writeFile(
              world.configPath,
              JSON.stringify(world.configuration, null, 2),
            ),
          ]
        : []),
      ...(filesystemJournal === undefined ? [] : [filesystemJournal.close()]),
      ...(fixtureServer === undefined
        ? []
        : [fixtureServer.close(world?.artifactsDirectory)]),
    ]);
    const failures = results.filter(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    if (failures.length > 0) {
      throw new AggregateError(
        failures.map((failure) => failure.reason),
        "Failed to close E2E resources",
      );
    }
  };

  try {
    const definition = scenarios[options.caseId];
    const routes = await definition.routes(options.caseId);
    fixtureServer = await startFixtureServer((origin) => [
      ...(options.fixtureRoutes ?? []),
      ...routes(origin),
      ...startupFixtureRoutes,
    ]);
    world = await createWorld({
      runId: options.runId,
      caseId: options.caseId,
      attempt: options.attempt,
      fixtureOrigin: fixtureServer.origin,
    });
    const roots = world.configuration.roots;
    await definition.prepare(world, fixtureServer.origin);
    if (process.platform === "linux") {
      // Chromium binds SingletonSocket under TMPDIR. Linux limits its full path to 107 bytes.
      const alias = `/tmp/dmm-e2e-${randomUUID()}`;
      await symlink(roots.temporary, alias);
      temporaryAlias = alias;
      await writeFile(
        world.configPath,
        JSON.stringify({
          ...world.configuration,
          roots: { ...roots, temporary: alias },
        }),
      );
    }
    const inventoryRoots = {
      game: roots.game,
      steam: roots.steam,
      steamHttpCache: roots.steamHttpCache,
      appData: roots.appData,
      appConfig: roots.appConfig,
      appCache: roots.appCache,
      appLogs: roots.appLogs,
      webviewData: roots.webviewData,
      temporary: roots.temporary,
    };
    const before = Object.fromEntries(
      await Promise.all(
        Object.entries(inventoryRoots).map(async ([name, root]) => [
          name,
          await collectFileInventory(root),
        ]),
      ),
    );
    await mkdir(world.artifactsDirectory, { recursive: true });
    await writeFile(
      path.join(world.artifactsDirectory, "files-before.json"),
      JSON.stringify(before, null, 2),
    );
    filesystemJournal = startFilesystemJournal(
      inventoryRoots,
      world.artifactsDirectory,
    );

    const proxyBypass = "127.0.0.1,localhost";
    let wdioResult = { exitCode: 0, output: "" };
    for (const phase of scenarioPhases(options.caseId)) {
      if (
        options.caseId === "local-mod-name-recovery" &&
        phase === "restart-delete"
      )
        await seedPendingLocalName(world.directory);
      const environment = {
        ...process.env,
        DMM_E2E_CONFIG: world.configPath,
        DMM_E2E_ARTIFACTS: world.artifactsDirectory,
        DMM_E2E_RUN_ID: world.configuration.runId,
        DMM_E2E_CASE_ID: world.configuration.caseId,
        DMM_E2E_PHASE: phase,
        DMM_E2E_INTENTIONAL_TIMEOUT: options.intentionalTimeout ? "1" : "0",
        DMM_E2E_ALLOW_NATIVE_INPUT: options.allowNativeInput ? "1" : "0",
        HTTP_PROXY: fixtureServer.origin,
        HTTPS_PROXY: fixtureServer.origin,
        ALL_PROXY: fixtureServer.origin,
        NO_PROXY: proxyBypass,
        no_proxy: proxyBypass,
      };
      const outputPath = path.join(
        world.artifactsDirectory,
        `wdio-${phase}.log`,
      );
      const phaseResult = options.runPhase
        ? await options.runPhase(environment, outputPath)
        : await runCefPhase({
            binaryPath: path.resolve(options.binaryPath ?? defaultBinaryPath),
            cwd: desktopRoot,
            environment,
            outputPath,
            timeoutMs: scenarioTimeoutMs(options.caseId) + 30_000,
            exit: definition.exit(phase),
          });
      if (phaseResult.exitCode === 0)
        await verifyPhase(options.caseId, world.directory, phase);
      wdioResult = {
        exitCode: phaseResult.exitCode,
        output: wdioResult.output + phaseResult.output,
      };
      if (
        phaseResult.exitCode !== 0 ||
        fixtureServer.unmatchedRequests().length > 0
      )
        break;
    }
    // A leak stops later phases, so the scenario's request counts would mislead.
    if (
      wdioResult.exitCode === 0 &&
      fixtureServer.unmatchedRequests().length === 0
    )
      definition.verifyNetwork(options.caseId, fixtureServer.requests());
    await closeResources();
    const after = Object.fromEntries(
      await Promise.all(
        Object.entries(inventoryRoots).map(async ([name, root]) => [
          name,
          await collectFileInventory(root),
        ]),
      ),
    );
    await writeFile(
      path.join(world.artifactsDirectory, "files-after.json"),
      JSON.stringify(after, null, 2),
    );

    const unexpectedRequests = describeRequests(
      fixtureServer.unmatchedRequests(),
    );
    const expectedFailureObserved =
      options.intentionalTimeout === true &&
      wdioResult.exitCode !== 0 &&
      wdioResult.output.includes("intentional harness timeout");
    const passed =
      unexpectedRequests.length === 0 &&
      (options.intentionalTimeout === true
        ? expectedFailureObserved
        : wdioResult.exitCode === 0);
    const result: RunResult = {
      passed,
      expectedFailureObserved,
      exitCode: wdioResult.exitCode,
      worldDirectory: world.directory,
      elapsedMs: Date.now() - startedAt,
      unexpectedRequests,
    };
    await writeFile(
      path.join(world.artifactsDirectory, "result.json"),
      JSON.stringify(result, null, 2),
    );
    if (
      passed &&
      !options.intentionalTimeout &&
      options.retainPassedWorld !== true
    ) {
      await removeOwnedWorld(world.directory);
    }
    return result;
  } catch (runError) {
    if (!world) {
      await closeResources();
      throw runError;
    }
    const retained = world;
    const failures = await captureEvidence(retained.artifactsDirectory, {
      resources: closeResources,
      inventory: async () => {
        const roots = Object.entries(retained.configuration.roots).filter(
          ([name]) => name !== "world",
        );
        const snapshots: Record<string, Record<string, string>> = {};
        const errors = await captureEvidence(
          retained.artifactsDirectory,
          Object.fromEntries(
            roots.map(([name, directory]) => [
              name,
              async () => {
                snapshots[name] = await collectFileInventory(directory);
              },
            ]),
          ),
        );
        await writeFile(
          path.join(retained.artifactsDirectory, "files-after.json"),
          JSON.stringify({ ...snapshots, captureErrors: errors }, null, 2),
        );
      },
    });
    const result = {
      passed: false,
      expectedFailureObserved: false,
      exitCode: 1,
      worldDirectory: retained.directory,
      elapsedMs: Date.now() - startedAt,
      unexpectedRequests: describeRequests(
        fixtureServer?.unmatchedRequests() ?? [],
      ),
      error:
        runError instanceof Error ? describeError(runError) : String(runError),
      captureErrors: failures,
    };
    await writeFile(
      path.join(retained.artifactsDirectory, "result.json"),
      JSON.stringify(result, null, 2),
    );
    return result;
  }
};
