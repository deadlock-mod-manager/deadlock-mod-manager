import { create } from "zustand";
import type { LocalMod } from "@/types/mods";

export const moddingUrl = (mod: LocalMod): `/modding?${string}` =>
  `/modding?${new URLSearchParams({ mod: mod.remoteId || mod.id })}`;
export const fileName = (path: string) => path.split(/[/\\]/).pop() ?? path;

export const useBuild = create<{ path: string | null }>(() => ({ path: null }));
export const selectBuild = (path: string | null) => useBuild.setState({ path });

export const validBuild = (paths: string[]) => {
  const names = paths.map((path) => fileName(path).toLowerCase());
  return (
    paths.length > 0 &&
    new Set(names).size === paths.length &&
    paths.every((path) => path.endsWith(".vpk"))
  );
};
