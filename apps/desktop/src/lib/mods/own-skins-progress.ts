import { create } from "zustand";

/** The restore in progress, or null. Shuffle's controls wait for it. */
export const useOwnSkinsProgress = create<{
  progress: { done: number; total: number } | null;
}>()(() => ({ progress: null }));
