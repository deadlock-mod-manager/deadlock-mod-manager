import { expect, it, mock, spyOn } from "bun:test";
import { createMockLogger } from "@deadlock-mods/logging";
import * as Sentry from "@sentry/bun";

function runBot(scenario: string) {
  const result = Bun.spawnSync(
    [process.execPath, "--preload", import.meta.path, "src/index.ts"],
    {
      cwd: import.meta.dir + "/../..",
      env: { ...process.env, BOT_SHUTDOWN_TEST: scenario },
      timeout: 20_000,
    },
  );
  return {
    code: result.exitCode,
    steps: result.stdout.toString().trim().split(/\s+/),
  };
}

const scenario = process.env.BOT_SHUTDOWN_TEST;

// Preload this file in a child so Bun handles real rejections and process.exit.
if (scenario) {
  mock.module("@/instrument", () => ({}));
  mock.module("@/lib/env", () => ({
    env: { BOT_ENABLED: scenario !== "disabled" },
  }));
  mock.module("@/lib/logger", () => ({ logger: createMockLogger() }));
  mock.module("@/routers/health", () => ({ default: { routes: [] } }));
  mock.module("@/services/health", () => ({
    HealthService: { getInstance: () => ({}) },
  }));
  mock.module("@/services/bot-startup", () => ({
    BotStartupService: class {
      async initialize() {
        if (scenario === "reject") {
          await new Promise(() => {});
        }
      }
    },
  }));
  mock.module("@/services/cron", () => ({
    cronService: {
      async shutdown() {
        process.stdout.write("cron ");
        if (scenario === "reject") {
          process.emit("SIGTERM");
          throw new Error("failed to drain");
        }
        if (scenario === "disabled") {
          await new Promise(() => {});
        }
        if (scenario === "overlap") {
          void Promise.reject(new Error("during shutdown"));
          await new Promise(() => {});
        }
      },
    },
  }));
  mock.module("@/lib/discord", () => ({
    default: {
      once: mock(),
      async destroy() {
        await new Promise((resolve) => setImmediate(resolve));
        process.stdout.write("discord ");
      },
    },
  }));
  mock.module("@/lib/langfuse-tracing", () => ({
    langfuseTracerProvider: {
      async forceFlush() {
        process.stdout.write("langfuse ");
      },
    },
  }));
  spyOn(Sentry, "flush").mockImplementation(async () => {
    process.stdout.write("flush ");
    if (scenario === "disabled") {
      await new Promise(() => {});
    }
    return true;
  });
  const serve = Bun.serve;
  spyOn(Bun, "serve").mockImplementation(() => {
    setImmediate(() => {
      if (scenario === "SIGINT" || scenario === "SIGTERM") {
        process.emit(scenario);
      } else if (scenario === "overlap") {
        process.emit("SIGTERM");
      } else {
        void Promise.reject(new Error("unhandled"));
      }
    });
    return serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: () => new Response(),
    });
  });
} else {
  it("restarts on a rejection during login even if cleanup fails", () => {
    expect(runBot("reject")).toEqual({
      code: 1,
      steps: ["cron", "discord", "langfuse", "flush"],
    });
  }, 25_000);

  it("bounds both cron and Sentry when the bot is disabled", () => {
    expect(runBot("disabled")).toEqual({
      code: 1,
      steps: ["cron", "langfuse", "flush"],
    });
  }, 25_000);

  it("escalates a graceful shutdown on rejection without repeating cleanup", () => {
    expect(runBot("overlap")).toEqual({
      code: 1,
      steps: ["cron", "discord", "langfuse", "flush"],
    });
  }, 25_000);

  it.each(["SIGINT", "SIGTERM"])(
    "drains and exits cleanly on %s",
    (signal) => {
      expect(runBot(signal)).toEqual({
        code: 0,
        steps: ["cron", "discord", "langfuse"],
      });
    },
    25_000,
  );
}
