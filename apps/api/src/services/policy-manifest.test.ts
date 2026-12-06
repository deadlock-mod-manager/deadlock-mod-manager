import { describe, expect, it } from "bun:test";
import type { PolicyRule } from "@deadlock-mods/database";
import { policyRulesToManifest } from "./policy-manifest-builder";

const rule = (updatedAt: Date): PolicyRule => ({
  id: "policy_rule_test",
  provider: "gamebanana",
  submissionType: "sound",
  submissionId: "42",
  kind: "blacklisted",
  active: true,
  reason: "unsafe",
  correction: null,
  restriction: null,
  createdBy: "moderator",
  createdAt: new Date("2026-08-29T12:00:00Z"),
  updatedAt,
});

describe("policyRulesToManifest", () => {
  it("uses the latest database update as a stable revision", () => {
    const manifest = policyRulesToManifest(
      [
        rule(new Date("2026-08-30T10:00:00Z")),
        { ...rule(new Date("2026-08-30T12:00:00Z")), submissionId: "43" },
      ],
      1,
      new Date("2026-08-30T13:00:00Z"),
    );

    expect(manifest.version).toBe(1);
    expect(manifest.revision).toBe(new Date("2026-08-30T12:00:00Z").getTime());
    expect(manifest.generatedAt).toBe("2026-08-30T13:00:00.000Z");
    expect(manifest.rules).toHaveLength(2);
  });

  it("advances the revision but omits deactivated rules", () => {
    const removed = {
      ...rule(new Date("2026-08-30T14:00:00Z")),
      active: false,
    };
    const manifest = policyRulesToManifest([removed], 1);

    expect(manifest.revision).toBe(new Date("2026-08-30T14:00:00Z").getTime());
    expect(manifest.rules).toEqual([]);
  });

  it("keeps edit restrictions out of v1 so older desktop releases still parse it", () => {
    const restricted: PolicyRule = {
      ...rule(new Date("2026-12-06T12:00:00Z")),
      submissionId: "44",
      kind: "edit_restricted",
      restriction: { level: "forbidden", excerpt: "Do not edit my mods." },
    };
    const rules = [rule(new Date("2026-08-30T12:00:00Z")), restricted];

    const v1 = policyRulesToManifest(rules, 1);
    expect(v1.rules.map((entry) => entry.kind)).toEqual(["blacklisted"]);
    expect(Object.keys(v1.rules[0] ?? {})).not.toContain("restriction");

    const v2 = policyRulesToManifest(rules, 2);
    expect(v2.version).toBe(2);
    expect(v2.rules.map((entry) => entry.kind)).toEqual([
      "blacklisted",
      "edit_restricted",
    ]);
  });
});
