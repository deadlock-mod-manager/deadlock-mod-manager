import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "bun:test";
import { randomUUID } from "node:crypto";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client, Pool } from "pg";
import * as schema from "../schema";
import { policyRules } from "../schema/policy-rules";
import {
  type PolicyIdentity,
  PolicyRuleRepository,
} from "./policy-rule.repository";

const testDatabaseUrl = process.env.MIGRATION_TEST_DATABASE_URL;
const CLASSIFIER = "license-classifier";
const LIFTED = "lifted";
const identity: PolicyIdentity = {
  provider: "gamebanana",
  submissionType: "mod",
  submissionId: "42",
};
const restriction = { level: "forbidden" as const, excerpt: "No edits." };

// Uses a fresh database on the explicitly supplied test server, never DATABASE_URL.
describe.skipIf(!testDatabaseUrl)("owner-checked policy rule writes", () => {
  const databaseName = `policy_rule_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new Client({ connectionString: testDatabaseUrl });
  let pool: Pool;
  let repository: PolicyRuleRepository;
  let databaseCreated = false;

  const seedRule = (fields: {
    createdBy: string;
    active: boolean;
    reason: string;
  }) =>
    pool.query(
      "INSERT INTO policy_rule (id, provider, submission_type, submission_id, kind, active, reason, restriction, created_by) VALUES ('policy_rule_x', 'gamebanana', 'mod', '42', 'edit_restricted', $1, $2, $3, $4)",
      [
        fields.active,
        fields.reason,
        JSON.stringify(restriction),
        fields.createdBy,
      ],
    );

  const classifierWrite = () =>
    repository.upsert(
      {
        ...identity,
        kind: "edit_restricted",
        reason: "restricted",
        restriction: { level: "permission", excerpt: "Ask me." },
        createdBy: CLASSIFIER,
      },
      { ownedBy: [CLASSIFIER], restorableReason: LIFTED },
    );

  const storedRule = async () =>
    (await repository.findIncludingInactive(identity, "edit_restricted")) ??
    undefined;

  beforeAll(async () => {
    if (!testDatabaseUrl)
      throw new Error("An explicit test server is required");
    await admin.connect();
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    databaseCreated = true;
    const url = new URL(testDatabaseUrl);
    url.pathname = `/${databaseName}`;
    pool = new Pool({ connectionString: url.toString() });
    repository = new PolicyRuleRepository(drizzle(pool, { schema }));
    const statements = await generateMigration(
      generateDrizzleJson({}),
      generateDrizzleJson({ policyRules }),
    );
    for (const statement of statements) {
      await pool.query(statement);
    }
  });

  beforeEach(async () => {
    await pool.query("TRUNCATE policy_rule");
  });

  afterAll(async () => {
    await pool?.end();
    if (databaseCreated) {
      await admin.query(`DROP DATABASE "${databaseName}"`);
    }
    await admin.end();
  });

  it("leaves a rule someone else took over unchanged", async () => {
    await seedRule({ createdBy: "audit", active: true, reason: "audited" });

    expect(await classifierWrite()).toBeNull();
    expect(
      await repository.delete(identity, "edit_restricted", {
        reason: LIFTED,
        ownedBy: [CLASSIFIER],
      }),
    ).toBe(false);
    const rule = await storedRule();
    expect(rule?.createdBy).toBe("audit");
    expect(rule?.active).toBe(true);
    expect(rule?.restriction).toEqual(restriction);
  });

  it("never reactivates a classifier rule a person switched off", async () => {
    await seedRule({
      createdBy: CLASSIFIER,
      active: false,
      reason: "restricted",
    });

    expect(await classifierWrite()).toBeNull();
    expect((await storedRule())?.active).toBe(false);
  });

  it("restores a rule the classifier lifted itself", async () => {
    await seedRule({ createdBy: CLASSIFIER, active: false, reason: LIFTED });

    expect((await classifierWrite())?.active).toBe(true);
    expect((await storedRule())?.restriction).toEqual({
      level: "permission",
      excerpt: "Ask me.",
    });
  });
});
