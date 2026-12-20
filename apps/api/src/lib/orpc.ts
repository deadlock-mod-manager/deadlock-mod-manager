import { ORPCError, os } from "@orpc/server";
import type { Context, Session } from "./context";
import { checkRateLimit } from "./rate-limiter";

export const o = os.$context<Context>();

export const publicProcedure = o;

const requireAuth = o.middleware(async ({ context, next }) => {
  if (!context.session?.user) {
    throw new ORPCError("UNAUTHORIZED");
  }
  return next({
    context: {
      session: context.session,
    },
  });
});

export const protectedProcedure = publicProcedure.use(requireAuth);

const requireAdmin = o.middleware(async ({ context, next }) => {
  if (!context.session?.user) {
    throw new ORPCError("UNAUTHORIZED");
  }

  const user = context.session.user as typeof context.session.user & {
    isAdmin?: boolean;
  };

  if (!user.isAdmin) {
    throw new ORPCError("FORBIDDEN", {
      message: "Admin access required",
    });
  }

  return next({
    context: {
      session: context.session,
    },
  });
});

export const adminProcedure = protectedProcedure.use(requireAdmin);

interface RateLimitOptions {
  maxRequests: number;
  windowSeconds: number;
}

const enforceRateLimit = async (
  key: string,
  options: RateLimitOptions,
  context: Context,
) => {
  const result = await checkRateLimit(key, {
    maxRequests: options.maxRequests,
    windowSeconds: options.windowSeconds,
  });

  context.resHeaders?.set("RateLimit-Limit", String(options.maxRequests));
  context.resHeaders?.set("RateLimit-Remaining", String(result.remaining));
  context.resHeaders?.set("RateLimit-Reset", String(result.resetSeconds));

  if (!result.allowed) {
    context.resHeaders?.set("Retry-After", String(result.retryAfterSeconds));
    throw new ORPCError("TOO_MANY_REQUESTS", {
      message: `Rate limit exceeded. Try again in ${result.retryAfterSeconds} seconds`,
    });
  }
};

/** Per-client rate limit keyed by procedure path and client IP. */
export function createRateLimitMiddleware(options: RateLimitOptions) {
  return o.middleware(async ({ path, context, next }) => {
    await enforceRateLimit(
      `${path.join(".")}:${context.clientIp}`,
      options,
      context,
    );
    return next({});
  });
}

/** Per-user rate limit keyed by procedure path and signed-in user, for procedures behind `protectedProcedure`. */
export function createUserRateLimitMiddleware(options: RateLimitOptions) {
  return os
    .$context<Context & { session: Session }>()
    .middleware(async ({ path, context, next }) => {
      await enforceRateLimit(
        `${path.join(".")}:user:${context.session.user.id}`,
        options,
        context,
      );
      return next({});
    });
}
