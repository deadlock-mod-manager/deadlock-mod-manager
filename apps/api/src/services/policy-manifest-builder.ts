import type { PolicyRule } from "@deadlock-mods/database";
import type {
  PolicyManifest,
  PolicyManifestV1,
  PolicyManifestV2,
} from "@deadlock-mods/shared";

export type PolicyManifestVersion = PolicyManifest["version"];

const ruleUpdatedAt = (rule: PolicyRule) =>
  rule.updatedAt ?? rule.createdAt ?? new Date(0);

const manifestHeader = (rules: PolicyRule[], generatedAt: Date) => ({
  revision: rules.reduce(
    (latest, rule) => Math.max(latest, ruleUpdatedAt(rule).getTime()),
    0,
  ),
  generatedAt: generatedAt.toISOString(),
});

const manifestRule = <Kind extends PolicyRule["kind"]>(
  rule: PolicyRule,
  kind: Kind,
) => ({
  provider: rule.provider,
  submissionType: rule.submissionType,
  submissionId: rule.submissionId,
  kind,
  reason: rule.reason,
  correction: rule.correction ?? null,
  updatedAt: ruleUpdatedAt(rule).toISOString(),
});

/** Desktop releases before v2 reject unknown kinds and fields, so v1 leaves them out. */
const toManifestV1 = (
  rules: PolicyRule[],
  generatedAt: Date,
): PolicyManifestV1 => ({
  version: 1,
  ...manifestHeader(rules, generatedAt),
  rules: rules.flatMap((rule) =>
    rule.active && rule.kind !== "edit_restricted"
      ? [manifestRule(rule, rule.kind)]
      : [],
  ),
});

const toManifestV2 = (
  rules: PolicyRule[],
  generatedAt: Date,
): PolicyManifestV2 => ({
  version: 2,
  ...manifestHeader(rules, generatedAt),
  rules: rules
    .filter((rule) => rule.active)
    .map((rule) =>
      Object.assign(manifestRule(rule, rule.kind), {
        restriction: rule.restriction ?? null,
      }),
    ),
});

export const policyRulesToManifest = (
  rules: PolicyRule[],
  version: PolicyManifestVersion,
  generatedAt = new Date(),
): PolicyManifest =>
  version === 2
    ? toManifestV2(rules, generatedAt)
    : toManifestV1(rules, generatedAt);
