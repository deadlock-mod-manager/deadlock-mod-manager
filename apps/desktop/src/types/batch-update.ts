import type { BatchUpdateFailure } from "@/lib/mods/batch-update-failures";
import type {
  BatchUpdateResult,
  PendingSelection,
  UpdatableMod,
} from "@/types/mods";

export interface PendingUpdateSelection extends PendingSelection {
  target: UpdatableMod;
}

export interface BatchUpdateOutcome extends BatchUpdateResult {
  selectionRequired: PendingUpdateSelection[];
}

/** What a finished run left to deal with, for reopening its dialog later. */
export interface BatchUpdateReview {
  targets: UpdatableMod[];
  /** Set when the run finished, with some mods failed or waiting for a choice. */
  result?: BatchUpdateOutcome;
  /** Set when the whole run failed. */
  failure?: BatchUpdateFailure;
}
