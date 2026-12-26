import { hasSameFiles } from "@/lib/launch-health/client-fingerprint";
import type { ClientModRef, SessionReport } from "@/lib/launch-health/types";
import { usePersistedStore } from "@/lib/store";
import { ModStatus } from "@/types/mods";

/**
 * The mod a crash report points at, while the files that crashed are still
 * enabled in the same profile and that profile is the active one.
 */
export const useEnabledCrashSuspect = ({
  crashSuspect,
  fingerprint,
}: SessionReport): ClientModRef | null => {
  const suspect =
    fingerprint.client?.mods.find(
      (mod) => mod.remoteId === crashSuspect?.modId,
    ) ?? null;
  const isEnabled = usePersistedStore(
    (state) =>
      suspect !== null &&
      state.activeProfileId === fingerprint.client?.profileId &&
      state.isModEnabledInCurrentProfile(suspect.remoteId) &&
      state.localMods.some(
        (mod) =>
          mod.remoteId === suspect.remoteId &&
          mod.status === ModStatus.Installed &&
          hasSameFiles(suspect, mod),
      ),
  );
  return isEnabled ? suspect : null;
};
