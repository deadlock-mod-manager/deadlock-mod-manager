import { beforeEach, expect, it, mock, spyOn } from "bun:test";
import {
  type ModLicense,
  ModLicenseRepository,
  type NewModLicense,
  type NewPolicyRule,
  type PolicyRule,
  PolicyRuleRepository,
} from "@deadlock-mods/database";

const LICENSE =
  "You may NOT modify or redistribute my mod in ANY way. All other usages are a breach of license.";
const INPUT = {
  submissionType: "mod" as const,
  submissionId: "630975",
  modName: "Plague Doctor Pocket Mod",
  license: LICENSE,
  checklist: [] as [],
};
const JEV_ANSWER = {
  model: "jev-test",
  answers: {
    local_edit: {
      type: "choice",
      choice: "forbidden",
      confidence: 0.9,
      probabilities: { forbidden: 0.9 },
    },
    blanket_edit_ban: { type: "noul", noul: 0.95 },
    applies_to_this_mod: { type: "noul", noul: 0.9 },
  },
};

// Bun module mocks persist across files; isolate this suite in its own process.
if (process.env.DMM_MOD_LICENSE_TEST_CHILD !== "1") {
  it("retries license rule sync in an isolated process", () => {
    const result = Bun.spawnSync([process.execPath, "test", import.meta.path], {
      env: { ...process.env, DMM_MOD_LICENSE_TEST_CHILD: "1" },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(new TextDecoder().decode(result.stderr)).toContain("2 pass");
    expect(result.exitCode).toBe(0);
  });
} else {
  mock.module("@/lib/env", () => ({ env: { TYPESAFE_API_KEY: "test-key" } }));
  mock.module("./feature-flags", () => ({
    featureFlagsService: {
      isFeatureEnabled: () => ({ unwrapOr: async () => true }),
    },
  }));
  const { recordModLicense } = await import("./mod-license");

  // In-memory stand-ins for the two tables, so a sync's writes persist into the next one.
  let storedLicense: ModLicense | null;
  let storedRule: PolicyRule | null;
  let failNextRuleWrite: boolean;
  let jevCalls: number;

  beforeEach(() => {
    storedLicense = null;
    storedRule = null;
    failNextRuleWrite = false;
    jevCalls = 0;
    spyOn(globalThis, "fetch").mockImplementation(async () => {
      jevCalls += 1;
      return Response.json(JEV_ANSWER);
    });
    spyOn(ModLicenseRepository.prototype, "find").mockImplementation(
      async () => storedLicense,
    );
    spyOn(ModLicenseRepository.prototype, "upsert").mockImplementation(
      async (license: NewModLicense) => {
        storedLicense = {
          id: "mod_license_test",
          verdict: null,
          confidence: null,
          classification: null,
          modelVersion: null,
          classifiedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...storedLicense,
          ...license,
        };
        return storedLicense;
      },
    );
    spyOn(
      PolicyRuleRepository.prototype,
      "findIncludingInactive",
    ).mockImplementation(async () => storedRule);
    spyOn(PolicyRuleRepository.prototype, "upsert").mockImplementation(
      async (rule: NewPolicyRule) => {
        if (failNextRuleWrite) {
          failNextRuleWrite = false;
          throw new Error("connection reset");
        }
        storedRule = {
          id: "policy_rule_test",
          active: true,
          reason: null,
          correction: null,
          restriction: null,
          createdBy: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...rule,
        };
        return storedRule;
      },
    );
  });

  it("stores the rule on the next identical sync after a failed rule write", async () => {
    failNextRuleWrite = true;
    await expect(recordModLicense(INPUT)).rejects.toThrow("connection reset");
    expect(storedLicense?.verdict).toBe("forbidden");
    expect(storedRule).toBeNull();

    await recordModLicense(INPUT);

    expect(jevCalls).toBe(1);
    expect(storedRule?.active).toBe(true);
    expect(storedRule?.restriction?.level).toBe("forbidden");
  });

  it("leaves a rule a person switched off alone", async () => {
    await recordModLicense(INPUT);
    if (!storedRule) throw new Error("Expected a stored rule");
    storedRule = {
      ...storedRule,
      active: false,
      reason: "Switched off by a moderator",
    };

    await recordModLicense(INPUT);

    expect(storedRule.active).toBe(false);
  });
}
