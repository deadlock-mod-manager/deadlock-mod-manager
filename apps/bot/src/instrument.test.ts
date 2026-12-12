import { expect, test } from "bun:test";

test("reports handled bot errors once after the instrumentation preload", () => {
  const result = Bun.spawnSync(
    [
      process.execPath,
      "--no-env-file",
      "--preload",
      "./src/instrument.ts",
      "./tests/fixtures/report-error.ts",
    ],
    {
      cwd: import.meta.dir + "/..",
      env: {
        NODE_ENV: "production",
        COMMIT_SHA: "0123456789abcdef0123456789abcdef01234567",
        SENTRY_DSN: "https://test@localhost/1",
        DATABASE_URL: "postgres://localhost/test",
        BOT_TOKEN: "test",
        OPENAI_API_KEY: "test",
        LANGFUSE_SECRET_KEY: "test",
        LANGFUSE_PUBLIC_KEY: "test",
      },
      timeout: 15_000,
    },
  );
  expect(
    result.exitCode,
    result.stderr.toString() || result.stdout.toString(),
  ).toBe(0);
}, 20_000);
