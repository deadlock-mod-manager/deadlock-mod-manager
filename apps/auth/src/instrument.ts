import { sentryOptions } from "@deadlock-mods/instrumentation";
import * as Sentry from "@sentry/bun";
import { env } from "./lib/env";
import { sentryRelease } from "./version";

Sentry.init({
  ...sentryOptions,
  ...sentryRelease,
  dsn: env.SENTRY_DSN,
  environment: env.NODE_ENV,
  ignoreTransactions: [...sentryOptions.ignoreTransactions, /^GET \/assets\//],
});
