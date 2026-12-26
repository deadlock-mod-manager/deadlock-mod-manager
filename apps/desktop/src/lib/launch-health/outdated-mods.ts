import type { LocalMod } from "@/types/mods";
import { toIsoString } from "./client-fingerprint";
import { modFilesChanged } from "./evaluate";
import type {
  OutdatedModFinding,
  OutdatedModFindings,
  SessionReport,
} from "./types";

/**
 * Works through finished sessions oldest first. A crash proven to come from a
 * mod's file marks the mod; a later session that closed normally with the mod
 * loaded clears it.
 */
export const updateOutdatedMods = (
  findings: OutdatedModFindings,
  reports: readonly SessionReport[],
): OutdatedModFindings => {
  const next = { ...findings };
  const ordered = [...reports].sort((a, b) =>
    a.startedAt.localeCompare(b.startedAt),
  );
  for (const { classification, crashSuspect, fingerprint } of ordered) {
    const mods = fingerprint.client?.mods ?? [];
    if (classification === "clean") {
      if (!fingerprint.addonPaths.some((path) => path.vpkCount > 0)) continue;
      for (const mod of mods) delete next[mod.remoteId];
    } else if (crashSuspect?.evidence) {
      const mod = mods.find((item) => item.remoteId === crashSuspect.modId);
      if (!mod) continue;
      next[mod.remoteId] = {
        mod,
        resourcePath: crashSuspect.resourcePath,
        evidence: crashSuspect.evidence,
      };
    }
  }
  return next;
};

/** The mod's finding, unless an update or reinstall replaced the files. */
export const currentFinding = (
  finding: OutdatedModFinding | undefined,
  mod: Pick<LocalMod, "downloadedAt" | "activeVariantArchive">,
): OutdatedModFinding | null =>
  finding &&
  !modFilesChanged(finding.mod, {
    ...finding.mod,
    downloadedAt: toIsoString(mod.downloadedAt),
    variant: mod.activeVariantArchive ?? null,
  })
    ? finding
    : null;
