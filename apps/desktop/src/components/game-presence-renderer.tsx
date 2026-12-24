import type { PresenceBuildConfig } from "@deadlock-mods/deadlock-discord-presence";
import { invoke } from "@tauri-apps/api/core";
import { useEffect } from "react";
import { usePresenceFacts } from "@/hooks/use-presence-facts";
import { findPresenceSetup } from "@/lib/game-presence/setup";
import logger from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";

export const GamePresenceRenderer = () => {
  const enabled = usePersistedStore((s) => s.gamePresenceEnabled);
  const setup = usePersistedStore((s) =>
    findPresenceSetup(s.gamePresencePresets, s.activeGamePresencePresetId),
  );
  const { hidePartySize, modCount, profileName } = usePresenceFacts();

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const presenceConfig: PresenceBuildConfig = {
      setup,
      hidePartySize,
      modCount,
      profileName,
    };

    invoke("start_game_presence_watcher", { presenceConfig }).catch((error) => {
      logger.withError(error).warn("Failed to start game presence watcher");
    });
  }, [enabled, setup, hidePartySize, modCount, profileName]);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    return () => {
      invoke("stop_game_presence_watcher").catch((error) => {
        logger.withError(error).warn("Failed to stop game presence watcher");
      });
    };
  }, [enabled]);

  return null;
};
