import type { Logger } from "@deadlock-mods/logging";
import { Hono } from "hono";
import type { HealthResponse } from "@/types/health";
import { build } from "@/version";

export const createHealthRouter = ({
  check,
  logger,
}: {
  check: () => Promise<HealthResponse>;
  logger: Logger;
}) => {
  const router = new Hono();

  router.get("/health", (c) => {
    c.header("Cache-Control", "public, max-age=0, s-maxage=15");
    return c.json(
      {
        status: "ok",
        db: { alive: true }, // For backward compatibility
        ...build,
      },
      200,
    );
  });

  router.get("/health/ready", async (c) => {
    const result = await check();

    if (result.status !== "ok") {
      logger.withMetadata({ health: result }).warn("Readiness check degraded");
      return c.json(result, 503);
    }

    return c.json(result, 200);
  });

  return router;
};
