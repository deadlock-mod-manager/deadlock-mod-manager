import { useQuery } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";

interface PresenceHero {
  codename: string;
  name: string;
}

export const usePresenceHeroes = () =>
  useQuery({
    queryKey: ["game-presence-heroes"],
    queryFn: () => invoke<PresenceHero[]>("get_game_presence_heroes"),
    staleTime: Number.POSITIVE_INFINITY,
  });
