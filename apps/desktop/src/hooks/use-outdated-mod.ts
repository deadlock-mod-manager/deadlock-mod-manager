import { currentFinding } from "@/lib/launch-health/outdated-mods";
import type { OutdatedModFinding } from "@/lib/launch-health/types";
import { usePersistedStore } from "@/lib/store";
import type { LocalMod } from "@/types/mods";

/** What a crash proved wrong with the mod's installed files, if anything. */
export const useOutdatedMod = (mod: LocalMod): OutdatedModFinding | null => {
  const finding = usePersistedStore(
    (state) => state.outdatedMods[mod.remoteId],
  );
  return currentFinding(finding, mod);
};
