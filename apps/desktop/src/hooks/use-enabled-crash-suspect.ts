import type { ClientModRef, SessionReport } from "@/lib/launch-health/types";
import { usePersistedStore } from "@/lib/store";
import { ModStatus } from "@/types/mods";

/**
 * The mod a crash report points at, while it is still enabled in the profile
 * that crashed and that profile is the active one.
 */
export const useEnabledCrashSuspect = ({
  crashSuspect,
  fingerprint,
}: SessionReport): ClientModRef | null => {
  const modId = crashSuspect?.modId ?? null;
  const isEnabled = usePersistedStore(
    (state) =>
      modId !== null &&
      state.activeProfileId === fingerprint.client?.profileId &&
      state.isModEnabledInCurrentProfile(modId) &&
      state.localMods.some(
        (mod) => mod.remoteId === modId && mod.status === ModStatus.Installed,
      ),
  );
  if (!isEnabled) return null;
  return fingerprint.client?.mods.find((mod) => mod.remoteId === modId) ?? null;
};
