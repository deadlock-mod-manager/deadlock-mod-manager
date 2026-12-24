import { replaceEqualDeep } from "@tanstack/react-query";
import type { checkModUpdates } from "@/lib/api-client";
import { fileIdFromDownloadUrl } from "@/lib/mod-interchange";
import { canCheckModUpdates } from "@/lib/mods/mod-updates";
import type { LocalMod } from "@/types/mods";

type ModToCheck = Parameters<typeof checkModUpdates>[0][number];

interface UpdateCheck {
  mods: ModToCheck[];
  revision: number;
}

const UNKNOWN_INSTALL_DATE = new Date(0);

// Unchanged mods keep their entry, so comparing them is a reference check.
const modsToCheckCache = new WeakMap<LocalMod, ModToCheck>();

const toModToCheck = (mod: LocalMod): ModToCheck => {
  const cached = modsToCheckCache.get(mod);
  if (cached) return cached;
  const entry = {
    remoteId: mod.remoteId,
    source: mod.source,
    installedAt:
      mod.downloadedAt ??
      mod.selectedDownloads?.[0]?.createdAt ??
      mod.createdAt ??
      UNKNOWN_INSTALL_DATE,
    selectedFileIds:
      mod.selectedDownloads?.flatMap((download) => {
        const id = fileIdFromDownloadUrl(download.url);
        return id === null ? [] : [String(id)];
      }) ?? [],
    selectedFileNames:
      mod.selectedDownloads?.map((download) => download.name) ?? [],
  };
  modsToCheckCache.set(mod, entry);
  return entry;
};

// Every mod card subscribes, so derive once per localMods change.
let lastLocalMods: LocalMod[] | undefined;
let lastCheck: UpdateCheck = { mods: [], revision: 0 };

/**
 * What the update check sends for the library. The revision stands in for the
 * list in the query key: every card observes that query, and React Query hashes
 * the key on each observer render, so keying on the list cost O(n) per card.
 */
export const selectModsToCheck = ({
  localMods,
}: {
  localMods: LocalMod[];
}): UpdateCheck => {
  if (localMods !== lastLocalMods) {
    lastLocalMods = localMods;
    // A mod can change in ways the check never sends; those must not redo it.
    const mods = replaceEqualDeep(
      lastCheck.mods,
      localMods.filter(canCheckModUpdates).map(toModToCheck),
    );
    if (mods !== lastCheck.mods) {
      lastCheck = { mods, revision: lastCheck.revision + 1 };
    }
  }
  return lastCheck;
};
