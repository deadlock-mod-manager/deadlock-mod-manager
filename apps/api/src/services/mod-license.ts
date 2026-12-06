import { isDeepStrictEqual } from "node:util";
import {
  db,
  type EditRestriction,
  type LicenseChecklist,
  type ModLicense,
  ModLicenseRepository,
  type PolicyIdentity,
  PolicyRuleRepository,
  type PolicySubmissionType,
} from "@deadlock-mods/database";
import type { GameBanana } from "@deadlock-mods/shared";
import { env } from "@/lib/env";
import { generateHash } from "@/lib/utils";
import { featureFlagsService } from "./feature-flags";
import {
  classifyWithJev,
  isSwitchedOffByPerson,
  LICENSE_CLASSIFIER,
  LIFTED_REASON,
  type LicenseResult,
  licensePlainText,
  RESTRICTED_REASON,
  restrictionFor,
  settleInCode,
} from "./license-classifier";

/**
 * Lets the classifier write `edit_restricted` rules. Stays off until every API
 * pod serves manifest v2, because older pods reject the kind and fail the
 * whole manifest.
 */
const RESTRICTIONS_FLAG = "license-edit-restrictions";

const licenseRepository = new ModLicenseRepository(db);
const policyRepository = new PolicyRuleRepository(db);

export interface ModLicenseInput {
  submissionType: PolicySubmissionType;
  submissionId: string;
  modName: string;
  license: string;
  checklist: GameBanana.GameBananaLicenseChecklist | [];
}

const toChecklist = (
  checklist: ModLicenseInput["checklist"],
): LicenseChecklist =>
  Array.isArray(checklist)
    ? { yes: [], ask: [], onlyIfSame: [], no: [] }
    : {
        yes: checklist.yes ?? [],
        ask: checklist.ask ?? [],
        onlyIfSame: checklist.only_if_same ?? [],
        no: checklist.no ?? [],
      };

const storedResult = (license: ModLicense): LicenseResult | null =>
  license.verdict === null
    ? null
    : {
        verdict: license.verdict,
        confidence: license.confidence ?? 1,
        classification: license.classification,
        modelVersion: license.modelVersion ?? "rule",
      };

const classify = async (
  modName: string,
  text: string,
  checklist: LicenseChecklist,
  signal?: AbortSignal,
): Promise<LicenseResult | null> => {
  const settled = settleInCode(text);
  if (settled) return settled;
  if (!env.TYPESAFE_API_KEY) return null;
  return await classifyWithJev(
    env.TYPESAFE_API_KEY,
    { modName, text, checklist },
    signal,
  );
};

const syncEditRestriction = async (
  identity: PolicyIdentity,
  restriction: EditRestriction | null,
) => {
  const rule = await policyRepository.findIncludingInactive(
    identity,
    "edit_restricted",
  );
  if (
    rule &&
    (rule.createdBy !== LICENSE_CLASSIFIER || isSwitchedOffByPerson(rule))
  ) {
    return;
  }
  if (restriction) {
    if (rule?.active && isDeepStrictEqual(rule.restriction, restriction)) {
      return;
    }
    await policyRepository.upsert(
      {
        ...identity,
        kind: "edit_restricted",
        reason: RESTRICTED_REASON,
        restriction,
        createdBy: LICENSE_CLASSIFIER,
      },
      { ownedBy: [LICENSE_CLASSIFIER], restorableReason: LIFTED_REASON },
    );
  } else if (rule?.active) {
    await policyRepository.delete(identity, "edit_restricted", {
      reason: LIFTED_REASON,
      ownedBy: [LICENSE_CLASSIFIER],
    });
  }
};

/**
 * Stores a submission's license, classifies it when its text is new, and keeps
 * the classifier's rule in step with the verdict on every sync, so a failed
 * rule write or a flag switched on later catches up.
 * Unclassified texts (no API key, or Jev failed) retry on the next sync; until
 * then an older restriction stays as it was.
 */
export const recordModLicense = async (
  input: ModLicenseInput,
  signal?: AbortSignal,
) => {
  const identity: PolicyIdentity = {
    provider: "gamebanana",
    submissionType: input.submissionType,
    submissionId: input.submissionId,
  };
  const checklist = toChecklist(input.checklist);
  const textHash = generateHash(input.license);
  const text = licensePlainText(input.license);
  const stored = await licenseRepository.find(identity);
  const sameText = stored?.textHash === textHash;
  const sameChecklist =
    sameText && isDeepStrictEqual(stored?.checklist, checklist);

  let result = stored && sameText ? storedResult(stored) : null;
  if (result) {
    if (!sameChecklist) {
      await licenseRepository.upsert({
        ...identity,
        license: input.license,
        checklist,
        textHash,
      });
    }
  } else {
    result = await classify(input.modName, text, checklist, signal);
    if (result || !sameChecklist) {
      await licenseRepository.upsert({
        ...identity,
        license: input.license,
        checklist,
        textHash,
        verdict: result?.verdict ?? null,
        confidence: result?.confidence ?? null,
        classification: result?.classification ?? null,
        modelVersion: result?.modelVersion ?? null,
        classifiedAt: result ? new Date() : null,
      });
    }
  }

  if (
    result &&
    (await featureFlagsService
      .isFeatureEnabled(RESTRICTIONS_FLAG)
      .unwrapOr(false))
  ) {
    await syncEditRestriction(identity, restrictionFor(result, text));
  }
};
