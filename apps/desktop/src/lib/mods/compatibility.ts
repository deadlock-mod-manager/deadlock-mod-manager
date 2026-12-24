import type {
  LocalizationChoice,
  LocalizationOverlayAnalysis,
} from "@/components/my-mods/localization-conflict-review";
import type {
  DataRepair,
  DataWarning,
} from "@/components/my-mods/data-compatibility-report";

export interface LocalizationResolution {
  conflictKey: string;
  winnerModId: string | null;
  winnerValue: string | null;
  winnerSourceVpk: string | null;
  useVanilla: boolean;
}

export interface LocalizationOverlayApplyResult {
  hasOverlay: boolean;
  outputPath: string | null;
  packedFiles: number;
  appliedTokens: number;
  appliedCompiledRows: number;
  dataRepairs: DataRepair[];
  dataWarnings: DataWarning[];
}

export function compatibilityResolutions(
  analysis: LocalizationOverlayAnalysis,
  choices: Readonly<Record<string, LocalizationChoice>>,
): LocalizationResolution[] {
  return buildResolutions(
    [...analysis.conflicts, ...analysis.compiledDataConflicts],
    choices,
  );
}

/**
 * Resolutions affecting compiled game data (`*.vdata_c`), the only conflict
 * choices that can change downstream data repairs and warnings during preview.
 */
export function compiledDataResolutions(
  analysis: LocalizationOverlayAnalysis,
  choices: Readonly<Record<string, LocalizationChoice>>,
): LocalizationResolution[] {
  return buildResolutions(analysis.compiledDataConflicts, choices);
}

function buildResolutions(
  conflicts: readonly (
    | LocalizationOverlayAnalysis["conflicts"][number]
    | LocalizationOverlayAnalysis["compiledDataConflicts"][number]
  )[],
  choices: Readonly<Record<string, LocalizationChoice>>,
): LocalizationResolution[] {
  const resolutions: LocalizationResolution[] = [];
  for (const conflict of conflicts) {
    const choice = choices[conflict.key] ?? "load-order";
    if (choice === "load-order") continue;
    if (choice === "vanilla") {
      resolutions.push({
        conflictKey: conflict.key,
        winnerModId: null,
        winnerValue: null,
        winnerSourceVpk: null,
        useVanilla: true,
      });
      continue;
    }
    const candidate =
      conflict.candidates[Number(choice.slice("candidate:".length))];
    if (!candidate) continue;
    resolutions.push({
      conflictKey: conflict.key,
      winnerModId: candidate.modId,
      winnerValue: "value" in candidate ? candidate.value : null,
      winnerSourceVpk: candidate.sourceVpk,
      useVanilla: false,
    });
  }
  return resolutions;
}

/**
 * Hydrate UI choices from the backend's `savedResolutions` so reopening the
 * review dialog preserves the player's previously saved conflict picks.
 */
export function hydrateSavedChoices(analysis: LocalizationOverlayAnalysis) {
  const saved = analysis.savedResolutions;
  const entries: [string, LocalizationChoice][] = [];
  if (!saved || saved.length === 0) {
    return Object.fromEntries(entries);
  }
  const byKey = new Map<string, LocalizationResolution>();
  for (const resolution of saved) {
    byKey.set(resolution.conflictKey, resolution);
  }
  for (const conflict of [
    ...analysis.conflicts,
    ...analysis.compiledDataConflicts,
  ]) {
    const resolution = byKey.get(conflict.key);
    if (!resolution) continue;
    if (resolution.useVanilla) {
      entries.push([conflict.key, "vanilla"]);
      continue;
    }
    const index = conflict.candidates.findIndex(
      (candidate) =>
        candidate.modId === resolution.winnerModId &&
        (resolution.winnerSourceVpk === null ||
          candidate.sourceVpk === resolution.winnerSourceVpk) &&
        (!("value" in candidate) ||
          resolution.winnerValue === null ||
          candidate.value === resolution.winnerValue),
    );
    if (index >= 0) {
      entries.push([conflict.key, `candidate:${index}`]);
    }
  }
  return Object.fromEntries(entries);
}

export function groupFindingsByMod<T>(
  items: readonly { modId: string; label: string; entry: T }[],
) {
  const mods = new Map<string, Map<string, T[]>>();
  for (const { modId, label, entry } of items) {
    let groups = mods.get(modId);
    if (!groups) {
      groups = new Map<string, T[]>();
      mods.set(modId, groups);
    }
    let list = groups.get(label);
    if (!list) {
      list = [];
      groups.set(label, list);
    }
    list.push(entry);
  }
  return [...mods].map(([modId, groups]) => ({
    modId,
    count: [...groups.values()].reduce((sum, list) => sum + list.length, 0),
    groups: [...groups].map(([label, entries]) => ({ label, entries })),
  }));
}

export function compatibilityRepairSummary(
  analysis: LocalizationOverlayAnalysis,
) {
  const repairCount =
    analysis.assetRepairs.length +
    analysis.dataRepairs.length +
    analysis.heroIdReassignments.length;
  const hasChanges =
    repairCount > 0 ||
    analysis.changedTokens > 0 ||
    analysis.newTokens > 0 ||
    analysis.changedRows > 0 ||
    analysis.newRows > 0 ||
    analysis.conflicts.length > 0 ||
    analysis.compiledDataConflicts.length > 0;
  return { repairCount, hasChanges };
}
