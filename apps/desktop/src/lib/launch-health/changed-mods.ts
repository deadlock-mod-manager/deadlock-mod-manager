import type { SessionChange } from "@/lib/launch-health/types";
import type { LocalMod } from "@/types/mods";

/** The library's mods among what changed; a mod removed since is left out. */
export const changedLibraryMods = (
  changes: SessionChange[],
  library: LocalMod[],
): LocalMod[] => {
  const changed = new Set(
    changes.flatMap((change) =>
      change.kind === "modsAdded" || change.kind === "modsUpdated"
        ? change.mods.map((mod) => mod.remoteId)
        : [],
    ),
  );
  return library.filter((mod) => changed.has(mod.remoteId));
};
