import {
  createRedisCache,
  FEATURE_FLAG_CACHE_NAMESPACE,
  FEATURE_FLAG_CACHE_TTL,
} from "@deadlock-mods/common";
import { redisConnectionOptions } from "@deadlock-mods/queue/connection";
import IORedis from "ioredis";
import { env } from "./env";
import { logger } from "./logger";

export const redis = new IORedis(env.REDIS_URL, redisConnectionOptions);

redis.on("error", (error) => {
  logger.withError(error).error("Redis error");
});

redis.on("connect", () => {
  logger.info("Redis connected");
});

/**
 * Shared cache-manager instance for the bot.
 */
export const cache = createRedisCache(env.REDIS_URL, {
  ttl: FEATURE_FLAG_CACHE_TTL,
  onError: (error) => logger.withError(error).warn("Redis cache error"),
});

export const featureFlagCache = createRedisCache(env.REDIS_URL, {
  ttl: FEATURE_FLAG_CACHE_TTL,
  namespace: FEATURE_FLAG_CACHE_NAMESPACE,
  onError: (error) => logger.withError(error).warn("Redis cache error"),
});

export default redis;
