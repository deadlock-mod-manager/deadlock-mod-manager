import type { Logger, WideEventContext } from "@deadlock-mods/logging";
import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware, isAPIError } from "better-auth/api";
import { z } from "zod";

/**
 * Sends Better Auth's errors to the request's wide event and its logs to the
 * app logger, and appends a plugin after the given plugins. Better Auth
 * catches errors and answers them itself, so they never reach Hono's onError.
 * onAPIError.onError gets unexpected errors and the errors before hooks throw.
 * The 5xx APIErrors that endpoints and after hooks answer with only reach an
 * after hook, which has to run last: after hooks run in plugin order, and a
 * later plugin's hook can still turn the response into a 5xx, as
 * oauth-provider's does after sign-in.
 */
export const withErrorReporting = <Plugins extends BetterAuthPlugin[]>(
  logger: Logger,
  wideEventContext: WideEventContext,
  plugins: [...Plugins],
): Pick<BetterAuthOptions, "onAPIError" | "logger"> & {
  plugins: [...Plugins, BetterAuthPlugin];
} => ({
  onAPIError: {
    onError(error) {
      if (isAPIError(error) && error.statusCode < 500) return;
      wideEventContext.get()?.fail(error);
    },
  },
  logger: {
    // Better Auth logs client mistakes, such as an expired OAuth state, at
    // error level too and gives no way to tell them from server failures, so
    // its logs skip Sentry. Its type says the message is a string, but it also
    // passes the Error itself or another caught value; the zod check covers it.
    log(level, message: string | Error, ...args) {
      const values = [message, ...args];
      const error = values.find(
        (value): value is Error => value instanceof Error,
      );
      const text =
        message instanceof Error
          ? message.message
          : z.string().safeParse(message).data;
      // JSON drops an Error's fields, so any other Error goes in as its stack.
      const details = (text === undefined ? values : args)
        .filter((value) => value !== error)
        .map((value) =>
          value instanceof Error ? (value.stack ?? value.message) : value,
        );
      const entry = logger.withMetadata(
        details.length > 0
          ? { details, skipSentry: true }
          : { skipSentry: true },
      );
      (error ? entry.withError(error) : entry)[level](
        text ?? "Better Auth logged a non-string message",
      );
    },
  },
  plugins: [
    ...plugins,
    {
      id: "error-reporting",
      hooks: {
        after: [
          {
            matcher: (ctx) =>
              isAPIError(ctx.context.returned) &&
              ctx.context.returned.statusCode >= 500,
            handler: createAuthMiddleware(async (ctx) => {
              wideEventContext.get()?.fail(ctx.context.returned);
            }),
          },
        ],
      },
    },
  ],
});
