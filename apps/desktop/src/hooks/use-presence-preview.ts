import type {
  DiscordActivity,
  PresenceSetup,
} from "@deadlock-mods/deadlock-discord-presence";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { usePresenceFacts } from "@/hooks/use-presence-facts";
import type { PresenceScope } from "@/types/game-presence";

const SAMPLE_HERO = "hornet";

/** Rendered by the code that builds the real status, with example game values. */
export const usePresencePreview = (
  setup: PresenceSetup,
  { phase, heroCodename }: PresenceScope,
) => {
  const facts = usePresenceFacts();
  const args = {
    presenceConfig: { setup, ...facts },
    phase,
    hero: heroCodename ?? SAMPLE_HERO,
  };
  return useQuery({
    queryKey: ["game-presence-preview", args],
    queryFn: () => invoke<DiscordActivity>("preview_game_presence", args),
    placeholderData: keepPreviousData,
    gcTime: 0,
  });
};
