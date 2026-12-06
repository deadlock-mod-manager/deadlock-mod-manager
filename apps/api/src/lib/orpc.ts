import { ORPCError, os } from "@orpc/server";
import type { Context } from "./context";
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
  /** `user` counts per signed-in user, falling back to the client IP without a session. */
  per?: "ip" | "user";
}

/** Per-client rate limit keyed by procedure path and client IP or user. */
export function createRateLimitMiddleware(options: RateLimitOptions) {
  return o.middleware(async ({ path, context, next }) => {
    const userId = options.per === "user" ? context.session?.user.id : null;
    const client = userId ? `user:${userId}` : context.clientIp;
    const key = `${path.join(".")}:${client}`;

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

    return next({});
  });
}
