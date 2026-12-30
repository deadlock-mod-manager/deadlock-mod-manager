import { FileserversResponseSchema } from "@deadlock-mods/shared";
import { CACHE_TTL } from "../../lib/constants";
import { createRateLimitMiddleware, publicProcedure } from "../../lib/orpc";
import { cache } from "../../lib/redis";
import { GameBananaProvider } from "../../providers/game-banana/index";

const gameBananaProvider = new GameBananaProvider();

const fileserversRateLimit = createRateLimitMiddleware({
  maxRequests: 60,
  windowSeconds: 60,
});

export const fileserversRouter = {
  getGameBananaFileservers: publicProcedure
    .use(fileserversRateLimit)
    .route({ method: "GET", path: "/v2/fileservers/gamebanana" })
    .output(FileserversResponseSchema)
    .handler(async () => {
      return await cache.wrap(
        "fileservers:gamebanana",
        () => gameBananaProvider.getFileservers(),
        CACHE_TTL.FILESERVERS,
      );
    }),
};
