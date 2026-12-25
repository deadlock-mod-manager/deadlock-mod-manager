import { db, type Mod, ReportRepository } from "@deadlock-mods/database";
import { REDIS_CHANNELS } from "@deadlock-mods/shared";
import { logger, wideEventContext } from "@/lib/logger";
import { cache, redisPublisher } from "@/lib/redis";
import {
  type GameBananaIdentity,
  gameBananaIdentitySlug,
} from "@/services/gamebanana-submission";

const reportRepository = new ReportRepository(db);

export class ModSyncHooksService {
  private static instance: ModSyncHooksService | null = null;

  private constructor() {}

  static getInstance(): ModSyncHooksService {
    if (!ModSyncHooksService.instance) {
      ModSyncHooksService.instance = new ModSyncHooksService();
    }
    return ModSyncHooksService.instance;
  }

  async onModFilesUpdated(
    mod: Pick<Mod, "id" | "name" | "remoteId" | "isAudio">,
    filesUpdatedAt: Date,
  ): Promise<void> {
    const wide = wideEventContext.get();
    const identity: GameBananaIdentity = {
      provider: "gamebanana",
      submissionType:
        mod.isAudio || mod.remoteId.startsWith("snd-") ? "sound" : "mod",
      submissionId: mod.remoteId.replace(/^snd-/, ""),
    };
    const slug = gameBananaIdentitySlug(identity);
    wide?.merge({
      hook: "onModFilesUpdated",
      modId: mod.id,
      modName: mod.name,
    });

    try {
      const deletedCount = await reportRepository.deleteByIdentity(identity);
      wide?.set("deletedReportCount", deletedCount);
      await cache.mdel([`reports:mod:${slug}`, `reports:counts:${slug}`]);
    } catch (error) {
      logger
        .withError(error)
        .withMetadata({ modId: mod.id, modName: mod.name })
        .error("Failed to clear reports after mod files update");
    }

    try {
      await redisPublisher.publish(
        REDIS_CHANNELS.MOD_FILES_UPDATED,
        JSON.stringify({
          type: "mod_files_updated",
          data: {
            ...identity,
            slug,
            modName: mod.name,
            filesUpdatedAt: filesUpdatedAt.toISOString(),
          },
        }),
      );
    } catch (error) {
      logger
        .withError(error)
        .withMetadata({
          modId: mod.id,
          channel: REDIS_CHANNELS.MOD_FILES_UPDATED,
        })
        .error("Failed to publish mod files updated event");
    }
  }
}
