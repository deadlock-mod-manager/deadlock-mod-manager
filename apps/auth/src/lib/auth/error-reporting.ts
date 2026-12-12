import type { Logger, WideEventContext } from "@deadlock-mods/logging";
import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware, isAPIError } from "better-auth/api";
import { z } from "zod";

/** A redirect or a client error, which Better Auth answers as intended. */
const isClientAPIError = (error: Error): boolean =>
  isAPIError(error) && error.statusCode < 500;

/**
 * Sends Better Auth's errors to the request's wide event and its logs to the
 * app logger. Better Auth catches errors and answers them itself, so they
 * never reach Hono's onError. onAPIError.onError gets unexpected errors and
 * the errors before hooks throw; the plugin withErrorReporting appends gets
 * the 5xx APIErrors that endpoints and after hooks answer with.
 */
export const errorReportingOptions = (
  logger: Logger,
  wideEventContext: WideEventContext,
): Pick<BetterAuthOptions, "onAPIError" | "logger"> => ({
  onAPIError: {
    onError(error) {
      if (!(error instanceof Error && isClientAPIError(error))) {
        wideEventContext.get()?.fail(error);
      }
    },
  },
  logger: {
    // Better Auth logs client mistakes, such as an expired OAuth state, at
    // error level too and gives no way to tell them from server failures, so
    // its logs skip Sentry. Its type says the message is a string, but it also
    // passes the Error itself or another caught value; the zod check covers it.
    log(level, message: string | Error, ...args) {
      const error =
        message instanceof Error
          ? message
          : args.find((arg): arg is Error => arg instanceof Error);
      const text = z.string().safeParse(message);
      // JSON drops an Error's fields, so any other Error goes in as its stack.
      const details = args
        .filter((arg) => arg !== error)
        .map((arg) =>
          arg instanceof Error ? (arg.stack ?? arg.message) : arg,
        );
      if (!text.success && !(message instanceof Error)) {
        details.unshift(message);
      }
      const entry = logger.withMetadata(
        details.length > 0
          ? { details, skipSentry: true }
          : { skipSentry: true },
      );
      (error ? entry.withError(error) : entry)[level](
        message instanceof Error
          ? message.message
          : (text.data ?? "Better Auth logged a non-string message"),
      );
    },
  },
});

/** Records the 5xx APIErrors that endpoints and after hooks answer with. */
const errorReportingPlugin = (
  wideEventContext: WideEventContext,
): BetterAuthPlugin => ({
  id: "error-reporting",
  hooks: {
    after: [
      {
        matcher: () => true,
        handler: createAuthMiddleware(async (ctx) => {
          const returned = ctx.context.returned;
          if (isAPIError(returned) && returned.statusCode >= 500) {
            wideEventContext.get()?.fail(returned);
          }
        }),
      },
    ],
  },
});

/**
 * Appends the error reporting plugin after the given plugins. Its after hook
 * has to run last: after hooks run in plugin order, and a later plugin's hook
 * can still turn the response into a 5xx, as oauth-provider's does after
 * sign-in.
 */
export const withErrorReporting = <Plugins extends BetterAuthPlugin[]>(
  wideEventContext: WideEventContext,
  plugins: [...Plugins],
): [...Plugins, BetterAuthPlugin] => [
  ...plugins,
  errorReportingPlugin(wideEventContext),
];
