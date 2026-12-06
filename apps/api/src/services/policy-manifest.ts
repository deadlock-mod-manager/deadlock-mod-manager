import { db, PolicyRuleRepository } from "@deadlock-mods/database";
import type { PolicyManifest } from "@deadlock-mods/shared";
import {
  type PolicyManifestVersion,
  policyRulesToManifest,
} from "./policy-manifest-builder";

const policyRepository = new PolicyRuleRepository(db);

export const getPolicyManifest = async (
  version: PolicyManifestVersion,
): Promise<PolicyManifest> =>
  policyRulesToManifest(await policyRepository.listAll(), version);
