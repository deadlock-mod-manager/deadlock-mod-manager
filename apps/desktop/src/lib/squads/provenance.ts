import type { ProfileId } from "@/types/profiles";

/**
 * Persisted before a friend's skin goes on, so planning again after a crash
 * mid-swap finishes the swap or puts the displaced mods back.
 */
export interface ProvenanceRecord {
  profileId: ProfileId;
  heroKey: string;
  memberId: string;
  placedRemoteId: string;
  displacedRemoteIds: string[];
  /**
   * `pending` from before any file change for this record until its install
   * completes. A placed mod that is off on a `settled` record was taken off by
   * the user, not by a crash, so it is released instead of put back on.
   * `undoing`: the server changed under a pending swap; the approval was for
   * the old server, so the swap is undone, never finished.
   */
  state: "settled" | "pending" | "undoing";
}

/** One record per profile, hero, member and placed mod; `state` is not part of its identity. */
export const sameRecord = (a: ProvenanceRecord, b: ProvenanceRecord) =>
  a.profileId === b.profileId &&
  a.heroKey === b.heroKey &&
  a.memberId === b.memberId &&
  a.placedRemoteId === b.placedRemoteId;

/** Mods a friend put on: left out of the user's own published loadout and the randomizer pool. */
export const friendPlacedModIds = (
  records: readonly ProvenanceRecord[],
): ReadonlySet<string> =>
  new Set(records.map((record) => record.placedRemoteId));

/** False when no server is saved and no friend skin is left to take back off, so the feature has nothing to do. */
export const hasSquadWork = (
  syncServerUrl: string | null,
  records: readonly ProvenanceRecord[],
): boolean => syncServerUrl !== null || records.length > 0;

/** Saved before a file change: an undo stays an undo. */
export const pendingRecord = (record: ProvenanceRecord): ProvenanceRecord => ({
  ...record,
  state: record.state === "undoing" ? "undoing" : "pending",
});
