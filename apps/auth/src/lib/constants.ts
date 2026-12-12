import { sentryRelease } from "@/version";
import { env } from "./env";

export const SENTRY_OPTIONS = {
  dsn: env.SENTRY_DSN,
  environment: env.NODE_ENV,
  tracesSampleRate: 0.01,
  ...sentryRelease,
  skipOpenTelemetrySetup: true, // Skip OpenTelemetry setup, we'll use our own.
};
