import { once } from "node:events";
import { createServer } from "node:net";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { runProcess } from "./process-control";
import type { Definition } from "./scenarios";

export const chromeDriverPath = () =>
  process.env.DMM_E2E_CHROMEDRIVER || "chromedriver";

const startupTimeoutMs = 60_000;

export const loopbackPort = async () => {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  server.close();
  await once(server, "close");
  return z.object({ port: z.int().min(1024).max(65535) }).parse(address).port;
};

const targets = z.array(z.object({ type: z.string(), url: z.string() }));
const driverStatus = z.object({ value: z.object({ ready: z.boolean() }) });

const waitForEndpoint = async (
  endpoint: string,
  ready: (response: Response) => Promise<boolean>,
  signal: AbortSignal,
) => {
  while (!signal.aborted) {
    const response = await fetch(endpoint, { signal, redirect: "error" }).catch(
      (error: Error) => {
        const cause = error.cause instanceof Error ? error.cause : error;
        if ("code" in cause && cause.code === "ECONNREFUSED") return;
        throw error;
      },
    );
    if (response) {
      if (!response.ok)
        throw new Error(`${endpoint} returned HTTP ${response.status}`);
      if (await ready(response)) return;
    }
    await delay(100, undefined, { signal });
  }
  signal.throwIfAborted();
};

type PhaseResult = { exitCode: number; output: string };

export const withLoopbackServer = async (
  options: Omit<Parameters<typeof runProcess>[0], "signal" | "onSpawn"> & {
    expectedExitCode?: number;
  },
  endpoint: string,
  ready: (response: Response) => Promise<boolean>,
  run: (pid: number) => Promise<PhaseResult>,
) => {
  const controller = new AbortController();
  let processId: number | undefined;
  const server = runProcess({
    ...options,
    signal: controller.signal,
    onSpawn: (pid) => {
      processId = pid;
    },
  });
  let result: PhaseResult;
  let status: Awaited<typeof server>;
  const deadline = AbortSignal.timeout(startupTimeoutMs);
  try {
    await Promise.race([
      waitForEndpoint(
        endpoint,
        ready,
        AbortSignal.any([controller.signal, deadline]),
      ),
      server.then(({ exitCode }) => {
        throw new Error(
          `${options.executable} exited with code ${exitCode} before ${endpoint} was ready. See ${options.outputPath}`,
        );
      }),
    ]).catch((error: Error) => {
      if (!deadline.aborted) throw error;
      throw new Error(
        `Timed out waiting for ${endpoint}. See ${options.outputPath}`,
        { cause: error },
      );
    });
    if (!processId) throw new Error(`Could not launch ${options.executable}`);
    result = await run(processId);
    // On Windows a PID can disappear before Node receives the child's exit.
    // Wait for that status before cleanup can turn a normal exit into an abort.
    if (result.exitCode === 0 && options.expectedExitCode !== undefined)
      await Promise.race([server, delay(10_000, undefined, { ref: false })]);
  } finally {
    controller.abort();
    status = await server;
  }
  if (
    result.exitCode === 0 &&
    options.expectedExitCode !== undefined &&
    status.exitCode !== options.expectedExitCode
  )
    throw new Error(
      `${options.executable} exited with code ${status.exitCode}, expected ${options.expectedExitCode}. See ${options.outputPath}`,
    );
  return result;
};

export const runCefPhase = async ({
  binaryPath,
  cwd,
  environment,
  outputPath,
  timeoutMs,
  exit,
}: {
  binaryPath: string;
  cwd: string;
  environment: NodeJS.ProcessEnv;
  outputPath: string;
  timeoutMs: number;
  exit: ReturnType<Definition["exit"]>;
}) => {
  const cdpPort = await loopbackPort();
  const log = (name: string) =>
    path.join(
      path.dirname(outputPath),
      `${name}-${environment.DMM_E2E_PHASE}.log`,
    );
  const runWdio = (pid: number, driverPort: number) =>
    runProcess({
      executable: process.execPath,
      args: [
        path.join(cwd, "node_modules", "@wdio", "cli", "bin", "wdio.js"),
        "run",
        "e2e/wdio.conf.ts",
      ],
      cwd,
      environment: {
        ...environment,
        DMM_E2E_BINARY: binaryPath,
        DMM_E2E_APP_PID: String(pid),
        DMM_E2E_CDP_PORT: String(cdpPort),
        DMM_E2E_DRIVER_PORT: String(driverPort),
      },
      outputPath,
      timeoutMs,
    });
  return withLoopbackServer(
    {
      executable: binaryPath,
      args: ["--disable-auto-update"],
      cwd,
      environment: { ...environment, DMM_E2E_CDP_PORT: String(cdpPort) },
      outputPath: log("app"),
      // Chromium helpers may hold inherited pipes after the browser has exited.
      closeOutputOnExit: true,
      timeoutMs: timeoutMs + 2 * startupTimeoutMs,
      // e2e_faults exits at the armed transaction checkpoint without unwinding.
      expectedExitCode:
        exit === "normal" ? 0 : exit === "crash" ? 86 : undefined,
    },
    `http://127.0.0.1:${cdpPort}/json/list`,
    async (response) =>
      targets
        .parse(await response.json())
        .some(
          ({ type, url }) =>
            type === "page" && /^https?:\/\/tauri\.localhost\//.test(url),
        ),
    async (pid) => {
      const driverPort = await loopbackPort();
      return withLoopbackServer(
        {
          executable: chromeDriverPath(),
          args: [`--port=${driverPort}`],
          cwd,
          environment,
          outputPath: log("chromedriver"),
          timeoutMs: timeoutMs + startupTimeoutMs,
        },
        `http://127.0.0.1:${driverPort}/status`,
        async (response) =>
          driverStatus.parse(await response.json()).value.ready,
        () => runWdio(pid, driverPort),
      );
    },
  );
};
