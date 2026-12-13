import { onError, ORPCError, ValidationError } from "@orpc/server";
import {
  RequestHeadersPlugin,
  ResponseHeadersPlugin,
} from "@orpc/server/plugins";
import type {
  StandardHandlerOptions,
  StandardHandlerPlugin,
} from "@orpc/server/standard";
import * as Sentry from "@sentry/bun";
import type { Context } from "@/lib/context";
import { wideEventContext } from "@/lib/logger";

export function createHandlerOptions(
  prefix: "/api" | "/rpc",
  ...plugins: StandardHandlerPlugin<Context>[]
): StandardHandlerOptions<Context> {
  return {
    plugins: [
      ...plugins,
      new RequestHeadersPlugin(),
      new ResponseHeadersPlugin(),
    ],
    clientInterceptors: [
      ({ path, next }) => {
        const span = Sentry.getActiveSpan();
        if (span) {
          Sentry.updateSpanName(
            Sentry.getRootSpan(span),
            `${prefix}/${path.join(".")}`,
          );
        }
        return next();
      },
      // Client interceptors see only procedure errors, not malformed requests.
      onError((error) => {
        // An ORPCError without a cause is a response the procedure chose.
        if (
          !(error instanceof ORPCError) ||
          (error.status >= 500 && error.cause)
        ) {
          wideEventContext.get()?.fail(error);
        }
      }),
    ],
    interceptors: [
      onError((error) => {
        const cause = error instanceof ORPCError ? error.cause : undefined;
        wideEventContext.get()?.set("orpcError", {
          name: error instanceof Error ? error.name : undefined,
          message: error instanceof Error ? error.message : String(error),
          code: error instanceof ORPCError ? error.code : undefined,
          ...(cause instanceof ValidationError && {
            validationIssues: cause.issues,
          }),
        });
      }),
    ],
  };
}
