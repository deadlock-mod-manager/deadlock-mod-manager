#!/usr/bin/env bun

/**
 * Imports manually reviewed license verdicts as `edit_restricted` policy rules.
 * Rules are owned by `license-audit-2026-12`, so the classifier never replaces them.
 * Classifier rules are taken over; rules a person made, or switched off, are left alone.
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
import {
  isSwitchedOffByPerson,
  LICENSE_CLASSIFIER,
  LIFTED_REASON,
  RESTRICTED_REASON,
} from "@/services/license-classifier";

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
  const args = process.argv.slice(2);
  const [path, flag] = args;
  if (
    !path ||
    path.startsWith("-") ||
    args.length > 2 ||
    (flag !== undefined && flag !== "--dry-run")
  ) {
    logger.error(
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
      (isSwitchedOffByPerson(existing) ||
        (existing.createdBy !== SEED_OWNER &&
          existing.createdBy !== LICENSE_CLASSIFIER))
    ) {
      skipped += 1;
      logger
        .withMetadata({
          ...submission,
          name,
          owner: existing.createdBy,
          active: existing.active,
        })
        .info("Skipped a rule a person owns or switched off");
      continue;
    }
    logger
      .withMetadata({ ...submission, level, author, name, dryRun })
      .info("Seeding license restriction");
    // The same ownership rules hold when the write commits, in case a person
    // changed the rule after the read above.
    const saved = dryRun
      ? true
      : await policyRepository.upsert(
          {
            ...identity,
            kind: "edit_restricted",
            reason: RESTRICTED_REASON,
            restriction: { level, excerpt },
            createdBy: SEED_OWNER,
          },
          {
            ownedBy: [SEED_OWNER, LICENSE_CLASSIFIER],
            restorableReason: LIFTED_REASON,
          },
        );
    if (saved) {
      created += 1;
    } else {
      skipped += 1;
    }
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
