import { create } from "zustand";
import type { OwnSkinsProgress } from "@/lib/mods/own-skins.types";

/** The restore in progress, or null. Shuffle's controls wait for it. */
export const useOwnSkinsProgress = create<{
  progress: OwnSkinsProgress | null;
}>()(() => ({ progress: null }));
