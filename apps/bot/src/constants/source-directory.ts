import type { SourceDirectoryEventKind } from "@deadlock-mods/database";
import type { SourceDecisionAction } from "@/types/source-directory";

export const SOURCE_DECISION_BUTTON_PREFIX = "source-dir";
export const SOURCE_REASON_MODAL_PREFIX = "source-dir-reason";
export const REASON_FIELD_ID = "reason";

export const SOURCE_DECISION_ACTIONS = [
  "approve",
  "hide",
  "remove",
  "block",
] as const;

export const SOURCE_EVENT_TITLES = {
  listed: "New source listed",
  reports_threshold: "Source hidden after player reports",
  reupload_match: "Source hidden: GameBanana re-upload match",
} satisfies Record<SourceDirectoryEventKind, string>;

export const SOURCE_EVENT_COLORS = {
  listed: 0x3b82f6,
  reports_threshold: 0xf59e0b,
  reupload_match: 0xef4444,
} satisfies Record<SourceDirectoryEventKind, number>;

export const SOURCE_DECISION_LABELS = {
  approve: "Approved",
  hide: "Hidden",
  remove: "Removed",
  block: "Removed and blocked",
} satisfies Record<SourceDecisionAction, string>;
