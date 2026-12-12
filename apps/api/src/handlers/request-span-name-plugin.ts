import type { Context } from "@orpc/server";
import type {
  StandardHandlerOptions,
  StandardHandlerPlugin,
} from "@orpc/server/standard";
import * as Sentry from "@sentry/bun";

/**
 * Names the request's root span after the procedure, under the handler's
 * prefix so RPC and OpenAPI calls stay apart. Hono only sees the wildcard
 * route the oRPC handler is mounted on.
 */
export class RequestSpanNamePlugin<
  T extends Context,
> implements StandardHandlerPlugin<T> {
  constructor(private readonly prefix: string) {}

  init(options: StandardHandlerOptions<T>): void {
    options.clientInterceptors ??= [];
    options.clientInterceptors.push(({ path, next }) => {
      const span = Sentry.getActiveSpan();
      if (span) {
        Sentry.updateSpanName(
          Sentry.getRootSpan(span),
          `${this.prefix}/${path.join(".")}`,
        );
      }
      return next();
    });
  }
}
