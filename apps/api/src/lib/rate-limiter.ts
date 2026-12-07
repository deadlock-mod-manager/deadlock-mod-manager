import { redis } from "./redis";

interface RateLimitConfig {
  /** Maximum number of requests allowed within the window */
  maxRequests: number;
  /** Time window in seconds */
  windowSeconds: number;
}

interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Seconds until the current window resets (from Redis TTL). */
  resetSeconds: number;
  retryAfterSeconds: number;
}

/**
 * Redis-backed fixed-window rate limiter.
 * Uses an atomic Lua script to avoid race conditions between INCR and EXPIRE.
 */
export async function checkRateLimit(
  key: string,
  config: RateLimitConfig,
): Promise<RateLimitResult> {
  const redisKey = `rate_limit:${key}`;

  const [current, ttl] = await redis.rateLimit(redisKey, config.windowSeconds);

  const resetSeconds = ttl > 0 ? ttl : config.windowSeconds;

  if (current > config.maxRequests) {
    return {
      allowed: false,
      remaining: 0,
      resetSeconds,
      retryAfterSeconds: resetSeconds,
    };
  }

  return {
    allowed: true,
    remaining: config.maxRequests - current,
    resetSeconds,
    retryAfterSeconds: 0,
  };
}

const DISTINCT_LIMIT_SCRIPT = `
local added = 0
for i = 3, #ARGV do
  if redis.call('SISMEMBER', KEYS[1], ARGV[i]) == 0 then added = added + 1 end
end
if redis.call('SCARD', KEYS[1]) + added > tonumber(ARGV[2]) then return 0 end
for i = 3, #ARGV do redis.call('SADD', KEYS[1], ARGV[i]) end
if redis.call('TTL', KEYS[1]) < 0 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return 1
`;

/**
 * Atomically adds `ids` to the set of distinct ids `key` has used in the window, unless that would
 * pass `maxDistinct`; ids seen before in the window cost nothing. Returns whether they were admitted.
 */
export async function checkDistinctLimit(
  key: string,
  config: { maxDistinct: number; windowSeconds: number },
  ids: readonly string[],
): Promise<boolean> {
  const allowed = await redis.eval(
    DISTINCT_LIMIT_SCRIPT,
    1,
    `rate_limit:distinct:${key}`,
    config.windowSeconds,
    config.maxDistinct,
    ...new Set(ids),
  );
  return allowed === 1;
}
