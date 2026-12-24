import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import type { DeepLinkData } from "@/hooks/use-deep-link";
import type { ModEntryPoint } from "@/lib/analytics/schema";
import { storageReady } from "./store/storage";

export const takeStartupDeepLink = async () => {
  // A failed read leaves the default profile active with persistence disabled.
  if (!(await storageReady()).ok) return null;
  return invoke<DeepLinkData | null>("take_startup_deep_link");
};

type OneClickInstalls = {
  /** Mods between link arrival and install finishing, keyed by slug. */
  active: Record<string, ModEntryPoint>;
};

export const useOneClickInstalls = create<OneClickInstalls>()(() => ({
  active: {},
}));

/** Returns false when the mod is already being handled. */
export const startOneClickInstall = (
  slug: string,
  entryPoint: ModEntryPoint,
): boolean => {
  if (slug in useOneClickInstalls.getState().active) {
    return false;
  }
  useOneClickInstalls.setState((state) => ({
    active: { ...state.active, [slug]: entryPoint },
  }));
  return true;
};

/** The toast that follows a mod's install from link arrival to its end. */
export const oneClickToastId = (slug: string) => `one-click-install:${slug}`;

export const finishOneClickInstall = (slug: string) =>
  useOneClickInstalls.setState((state) => {
    const { [slug]: _finished, ...active } = state.active;
    return { active };
  });
