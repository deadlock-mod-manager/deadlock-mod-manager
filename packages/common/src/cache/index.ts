import TTLCache from "@isaacs/ttlcache";
import { createKeyv } from "@keyv/redis";
import { createCache } from "cache-manager";

export const createTTLCache = <K, V>(
  options: TTLCache.Options<K, V>,
): TTLCache<K, V> => {
  return new TTLCache<K, V>({
    ...options,
  });
};

/**
 * Unlike the default cache, this cache does not do LRU tracking,
 * it is bound primarily by time. This cache is synchronous and is
 * meant to be used directly and not through the cache manager.
 */
export const TTL_CACHE = new TTLCache({
  max: 1000,
  ttl: 1000 * 60 * 15,
});

/**
 * Default TTL for cache entries (5 minutes)
 */
export const DEFAULT_CACHE_TTL = 5 * 60 * 1000;

/**
 * Default TTL for feature flags (1 hour)
 */
export const FEATURE_FLAG_CACHE_TTL = 60 * 60 * 1000;

export const FEATURE_FLAG_CACHE_NAMESPACE = "feature-flags";

/**
 * Cache type for use in type annotations.
 * This is the return type of createCache from cache-manager.
 */
export type Cache = ReturnType<typeof createCache>;

/**
 * Create a no-op cache that never stores or returns cached values.
 * Every wrap() call executes the function. Use in development to avoid stale responses.
 */
export const createNoOpCache = (): Cache => {
  return {
    wrap: <T>(_key: string, fn: () => Promise<T>): Promise<T> => fn(),
    get: async <T>(): Promise<T | undefined> => undefined,
    set: async <T>(_key: string, _value: T, _ttl?: number): Promise<T> =>
      _value,
    del: async (_key: string): Promise<boolean> => true,
    mdel: async (_keys: string[]): Promise<boolean> => true,
    clear: async (): Promise<boolean> => true,
  } as unknown as Cache;
};

/**
 * Create a Redis-backed cache using cache-manager with @keyv/redis.
 *
 * @param redisUrl - Redis connection URL (e.g., 'redis://localhost:6379')
 * @param options - Optional TTL, a namespace that limits clear() to this cache's
 *   own keys, and onError for failed Redis commands, which the store otherwise
 *   only reports as a cache miss or a no-op write
 * @returns A cache-manager Cache instance
 */
export const createRedisCache = (
  redisUrl: string,
  options?: {
    ttl?: number;
    namespace?: string;
    onError?: (error: Error | string) => void;
  },
): Cache => {
  const ttl = options?.ttl ?? DEFAULT_CACHE_TTL;
  const redisStore = createKeyv(redisUrl, {
    namespace: options?.namespace,
  });
  if (options?.onError) {
    redisStore.on("error", options.onError);
  }

  return createCache({
    stores: [redisStore],
    ttl,
  });
};
