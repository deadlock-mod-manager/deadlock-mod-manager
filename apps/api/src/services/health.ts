import { RuntimeError, toErrorMessage } from "@deadlock-mods/common";
import { db, sql } from "@deadlock-mods/database";
import { build } from "@/version";
import { logger } from "../lib/logger";
import { redis } from "../lib/redis";
import type { DbHealth, HealthResponse, RedisHealth } from "../types/health";

const CACHE_TTL_MS = 5_000;

export class HealthService {
  private static singleton: HealthService;
  private cache?: { result: HealthResponse; expiresAt: number };
  private inFlight?: Promise<HealthResponse>;

  static getInstance(): HealthService {
    if (!HealthService.singleton) {
      HealthService.singleton = new HealthService();
    }
    return HealthService.singleton;
  }

  async checkDb(): Promise<DbHealth> {
    try {
      await db.execute(sql`select 1`);
      return { alive: true };
    } catch (error) {
      logger.withError(error).error("DB health check failed");
      return { alive: false, error: toErrorMessage(error) };
    }
  }

  async checkRedis(): Promise<RedisHealth> {
    try {
      const pong = await redis.ping();
      if (pong !== "PONG") {
        throw new RuntimeError("Redis ping failed");
      }

      return { alive: true, configured: true };
    } catch (error) {
      logger.withError(error).error("Redis health check failed");
      return {
        alive: false,
        configured: true,
        error: toErrorMessage(error),
      };
    }
  }

  async check(): Promise<HealthResponse> {
    const [dbHealth, redisHealth] = await Promise.all([
      this.checkDb(),
      this.checkRedis(),
    ]);

    const healthy = dbHealth.alive && redisHealth.alive;

    return {
      status: healthy ? "ok" : "degraded",
      db: dbHealth,
      redis: redisHealth,
      ...build,
      spec: "/docs/openapi.json",
    };
  }

  async cachedCheck(): Promise<HealthResponse> {
    if (this.cache && Date.now() < this.cache.expiresAt) {
      return this.cache.result;
    }

    this.inFlight ??= this.check()
      .then((result) => {
        this.cache = { result, expiresAt: Date.now() + CACHE_TTL_MS };
        return result;
      })
      .finally(() => {
        this.inFlight = undefined;
      });
    return this.inFlight;
  }
}
