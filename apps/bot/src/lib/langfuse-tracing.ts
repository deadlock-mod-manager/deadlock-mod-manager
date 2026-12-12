import { LangfuseSpanProcessor } from "@langfuse/otel";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  AlwaysOnSampler,
  BasicTracerProvider,
} from "@opentelemetry/sdk-trace-base";
import { SHUTDOWN_STEP_MS } from "@/config/shutdown";
import { env } from "./env";

/**
 * Langfuse's own tracer provider, kept apart from Sentry's: it records every
 * AI span whatever Sentry samples, and no other library's spans. It exists
 * even with AI support off, so scripts that run the agent never fall back to
 * Sentry's provider.
 */
export const langfuseTracerProvider = new BasicTracerProvider({
  resource: resourceFromAttributes({ "service.name": "bot" }),
  sampler: new AlwaysOnSampler(),
  forceFlushTimeoutMillis: SHUTDOWN_STEP_MS,
  spanProcessors: [
    new LangfuseSpanProcessor({
      environment: env.NODE_ENV,
      secretKey: env.LANGFUSE_SECRET_KEY,
      publicKey: env.LANGFUSE_PUBLIC_KEY,
      baseUrl: env.LANGFUSE_BASE_URL,
      exportMode: "immediate",
    }),
  ],
});
