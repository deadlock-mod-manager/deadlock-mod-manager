#!/usr/bin/env bun

/**
 * Imports manually reviewed license verdicts as `edit_restricted` policy rules.
 * Rules are owned by `license-audit-2026-12`, so the classifier never replaces them.
 * Classifier rules are taken over; rules a person made are left alone.
 * Pass --dry-run to preview.
 *
 * Usage:
 *   pnpm --filter api seed-license-restrictions -- <verdicts.json> [--dry-run]
 *
 * Input: a JSON array of { submissionType, submissionId, level, excerpt, author, name }.
 */

import {
  db,
  type PolicyIdentity,
  PolicyRuleRepository,
} from "@deadlock-mods/database";
import {
  policyEditRestrictionSchema,
  policySubmissionTypeSchema,
} from "@deadlock-mods/shared";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { LICENSE_CLASSIFIER } from "@/services/mod-license";

const SEED_OWNER = "license-audit-2026-12";

const verdictsSchema = z.array(
  policyEditRestrictionSchema.extend({
    submissionType: policySubmissionTypeSchema,
    submissionId: z.string().regex(/^[1-9]\d*$/),
    author: z.string(),
    name: z.string(),
  }),
);

const seedLicenseRestrictions = async () => {
  const [path, flag] = process.argv.slice(2);
  if (!path) {
    console.error(
      "Usage: seed-license-restrictions <verdicts.json> [--dry-run]",
    );
    process.exit(1);
  }
  const dryRun = flag === "--dry-run";
  const verdicts = verdictsSchema.parse(await Bun.file(path).json());
  const policyRepository = new PolicyRuleRepository(db);
  let created = 0;
  let skipped = 0;

  for (const { level, excerpt, author, name, ...submission } of verdicts) {
    const identity: PolicyIdentity = { provider: "gamebanana", ...submission };
    const existing = await policyRepository.findIncludingInactive(
      identity,
      "edit_restricted",
    );
    if (
      existing &&
      existing.createdBy !== SEED_OWNER &&
      existing.createdBy !== LICENSE_CLASSIFIER
    ) {
      skipped += 1;
      console.log(
        `skip ${submission.submissionId} (${name}): owned by ${existing.createdBy}`,
      );
      continue;
    }
    console.log(
      `${level.padEnd(10)} ${submission.submissionId} ${author}: ${name}`,
    );
    if (!dryRun) {
      await policyRepository.upsert({
        ...identity,
        kind: "edit_restricted",
        reason: "The author's license restricts edits",
        restriction: { level, excerpt },
        createdBy: SEED_OWNER,
      });
    }
    created += 1;
  }

  logger
    .withMetadata({ created, skipped, dryRun })
    .info("Seeded license restrictions");
  process.exit(0);
};

seedLicenseRestrictions().catch((error) => {
  logger.withError(error).error("Failed to seed license restrictions");
  process.exit(1);
});
