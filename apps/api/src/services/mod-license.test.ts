import { expect, it, mock, spyOn } from "bun:test";
import {
  type ModLicense,
  ModLicenseRepository,
  type PolicyRule,
  PolicyRuleRepository,
} from "@deadlock-mods/database";
import { generateHash } from "@/lib/utils";

const LICENSE =
  "You may NOT modify or redistribute my mod in ANY way. All other usages are a breach of license.";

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
  mock.module("@/lib/env", () => ({ env: {} }));
  mock.module("./feature-flags", () => ({
    featureFlagsService: {
      isFeatureEnabled: () => ({ unwrapOr: async () => true }),
    },
  }));

  const classified: ModLicense = {
    id: "mod_license_test",
    provider: "gamebanana",
    submissionType: "mod",
    submissionId: "630975",
    license: LICENSE,
    checklist: { yes: [], ask: [], onlyIfSame: [], no: [] },
    textHash: generateHash(LICENSE),
    verdict: "forbidden",
    confidence: 0.9,
    classification: {
      probabilities: {},
      blanketEditBan: 0.95,
      appliesToThisMod: 0.9,
    },
    modelVersion: "jev-test",
    classifiedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const sync = async (rule: PolicyRule | null) => {
    spyOn(ModLicenseRepository.prototype, "find").mockResolvedValue(classified);
    const licenseWrite = spyOn(
      ModLicenseRepository.prototype,
      "upsert",
    ).mockResolvedValue(classified);
    spyOn(
      PolicyRuleRepository.prototype,
      "findIncludingInactive",
    ).mockResolvedValue(rule);
    const ruleWrite = spyOn(
      PolicyRuleRepository.prototype,
      "upsert",
    ).mockResolvedValue(null);
    const { recordModLicense } = await import("./mod-license");
    await recordModLicense({
      submissionType: "mod",
      submissionId: "630975",
      modName: "Plague Doctor Pocket Mod",
      license: LICENSE,
      checklist: [],
    });
    return { licenseWrite, ruleWrite };
  };

  it("writes the missing rule on an identical sync after a failed rule write", async () => {
    const { licenseWrite, ruleWrite } = await sync(null);

    expect(licenseWrite).not.toHaveBeenCalled();
    expect(ruleWrite).toHaveBeenCalledTimes(1);
    expect(ruleWrite.mock.calls[0]?.[0].restriction?.level).toBe("forbidden");
    mock.restore();
  });

  it("leaves a rule a person switched off alone", async () => {
    const { ruleWrite } = await sync({
      id: "policy_rule_test",
      provider: "gamebanana",
      submissionType: "mod",
      submissionId: "630975",
      kind: "edit_restricted",
      active: false,
      reason: "Switched off by a moderator",
      correction: null,
      restriction: { level: "forbidden", excerpt: LICENSE },
      createdBy: "license-classifier",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    expect(ruleWrite).not.toHaveBeenCalled();
    mock.restore();
  });
}
