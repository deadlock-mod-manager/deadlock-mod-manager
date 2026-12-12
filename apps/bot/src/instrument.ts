import { sentryOptions } from "@deadlock-mods/instrumentation";
import { setLangfuseTracerProvider } from "@langfuse/tracing";
import * as Sentry from "@sentry/bun";
import { env } from "./lib/env";
import { langfuseTracerProvider } from "./lib/langfuse-tracing";
import { sentryRelease } from "./version";

Sentry.init({
  ...sentryOptions,
  ...sentryRelease,
  dsn: env.SENTRY_DSN,
  environment: env.NODE_ENV,
});

setLangfuseTracerProvider(langfuseTracerProvider);
