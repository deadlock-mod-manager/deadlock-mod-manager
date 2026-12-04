import { describe, expect, it } from "bun:test";
import {
  decisionButtonId,
  parseDecisionButtonId,
} from "./source-directory-moderation";
import type { SourceDecision } from "@/types/source-directory";

describe("parseDecisionButtonId", () => {
  it("claims its own buttons and ignores other handlers' and malformed ones", () => {
    const decision: SourceDecision = {
      action: "block",
      entryId: "source_dir_01jabc",
    };
    expect(parseDecisionButtonId(decisionButtonId(decision))).toEqual(decision);
    for (const customId of [
      "forum-solve",
      "source-dir-reason:remove:source_dir_01jabc",
      "source-dir:delete:source_dir_01jabc",
      "source-dir:approve:",
      "source-dir:approve:source_dir_01jabc:extra",
    ]) {
      expect(parseDecisionButtonId(customId)).toBeNull();
    }
  });
});
