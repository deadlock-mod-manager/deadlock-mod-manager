import { useMemo } from "react";
import { create } from "zustand";
import { isDownloadInProgress, awaitsDownload } from "@/lib/download/status";
import { usePersistedStore } from "@/lib/store";
import type { LocalMod } from "@/types/mods";
import { type ProvenanceRecord, sameRecord } from "./provenance";
import type { ReconciliationPlan } from "./reconcile.types";

export type SquadDownloadCounts = {
  total: number;
  downloading: number;
  /** Not on this PC and not downloading. */
  missing: number;
};

/** Friends' skins the latest plan for the active profile puts on or keeps on: auto members' picks and accepted offers. */
export const usePlannedSkins = create<{ remoteIds: readonly string[] }>()(
  () => ({ remoteIds: [] }),
);

export const plannedFriendSkins = (
  plan: ReconciliationPlan,
  records: readonly ProvenanceRecord[],
): string[] => {
  const ids = new Set<string>();
  const leaving: ProvenanceRecord[] = [];
  for (const action of plan) {
    const step = action.kind === "defer" ? action.action : action;
    if (step.kind === "install") ids.add(step.mod.remoteId);
    if (step.kind === "restore" || step.kind === "release") {
      leaving.push(step.record);
    }
  }
  for (const record of records) {
    if (!leaving.some((left) => sameRecord(left, record))) {
      ids.add(record.placedRemoteId);
    }
  }
  return [...ids].sort();
};

const squadDownloadCounts = (
  remoteIds: readonly string[],
  localMods: readonly Pick<LocalMod, "remoteId" | "status">[],
): SquadDownloadCounts => {
  const statuses = new Map(localMods.map((mod) => [mod.remoteId, mod.status]));
  let downloading = 0;
  let missing = 0;
  for (const remoteId of remoteIds) {
    const status = statuses.get(remoteId);
    if (status !== undefined && isDownloadInProgress(status)) downloading++;
    if (awaitsDownload(status)) missing++;
  }
  return { total: remoteIds.length, downloading, missing };
};

/** Where the friends' skins the next match should show stand on this PC. */
export const useSquadDownloadCounts = (): SquadDownloadCounts => {
  const remoteIds = usePlannedSkins((state) => state.remoteIds);
  const localMods = usePersistedStore((state) => state.localMods);
  return useMemo(
    () => squadDownloadCounts(remoteIds, localMods),
    [remoteIds, localMods],
  );
};
