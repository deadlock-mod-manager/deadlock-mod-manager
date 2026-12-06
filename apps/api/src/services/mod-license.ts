import { isDeepStrictEqual } from "node:util";
import {
  db,
  type EditRestriction,
  type LicenseChecklist,
  ModLicenseRepository,
  type PolicyIdentity,
  PolicyRuleRepository,
  type PolicySubmissionType,
} from "@deadlock-mods/database";
import type { GameBanana } from "@deadlock-mods/shared";
import { env } from "@/lib/env";
import { generateHash } from "@/lib/utils";
import {
  classifyWithJev,
  type LicenseResult,
  licensePlainText,
  restrictionFor,
  settleInCode,
} from "./license-classifier";

/** `createdBy` on rules the classifier owns. Rules by anyone else are never touched. */
export const LICENSE_CLASSIFIER = "license-classifier";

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
  // Rules someone else made, and rules switched off (by a moderator or an
  // earlier allowed verdict), stay as they are.
  if (rule && (rule.createdBy !== LICENSE_CLASSIFIER || !rule.active)) return;
  if (restriction) {
    if (rule && isDeepStrictEqual(rule.restriction, restriction)) return;
    await policyRepository.upsert({
      ...identity,
      kind: "edit_restricted",
      reason: "The author's license restricts edits",
      restriction,
      createdBy: LICENSE_CLASSIFIER,
    });
  } else if (rule) {
    await policyRepository.delete(identity, "edit_restricted");
  }
};

/**
 * Stores a submission's license and classifies it when its text is new.
 * Unclassified texts (no API key, or Jev failed) retry on the next sync.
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
  const stored = await licenseRepository.find(identity);
  const sameText = stored?.textHash === textHash;
  const sameChecklist =
    sameText && isDeepStrictEqual(stored?.checklist, checklist);
  if (sameText && stored?.verdict !== null) {
    if (!sameChecklist) {
      await licenseRepository.upsert({
        ...identity,
        license: input.license,
        checklist,
        textHash,
      });
    }
    return;
  }

  const text = licensePlainText(input.license);
  const result = await classify(input.modName, text, checklist, signal);
  if (!result && sameChecklist) return;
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
  if (result) {
    await syncEditRestriction(identity, restrictionFor(result, text));
  }
};
