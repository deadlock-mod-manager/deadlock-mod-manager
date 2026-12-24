import { useDownloadsMigration } from "@/hooks/use-downloads-migration";
import { useGameRunningEvents } from "@/hooks/use-game-running";
import { useHeroDetection } from "@/hooks/use-hero-detection";
import { useModOrderMigration } from "@/hooks/use-mod-order-migration";

export const LibraryMaintenanceRenderer = () => {
  useModOrderMigration();
  useDownloadsMigration();
  useGameRunningEvents();
  useHeroDetection();
  return null;
};
