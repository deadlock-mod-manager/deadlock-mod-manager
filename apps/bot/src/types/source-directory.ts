import type { SOURCE_DECISION_ACTIONS } from "@/constants/source-directory";

export type SourceDecisionAction = (typeof SOURCE_DECISION_ACTIONS)[number];

export interface SourceDecision {
  action: SourceDecisionAction;
  entryId: string;
}
