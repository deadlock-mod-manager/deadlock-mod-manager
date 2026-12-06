import { and, asc, eq, inArray, or } from "drizzle-orm";
import type { Database } from "../client";
import {
  type NewPolicyRule,
  type PolicyProvider,
  type PolicyRule,
  type PolicyRuleKind,
  type PolicySubmissionType,
  policyRules,
} from "../schema/policy-rules";

export interface PolicyIdentity {
  provider: PolicyProvider;
  submissionType: PolicySubmissionType;
  submissionId: string;
}

export class PolicyRuleRepository {
  constructor(private readonly db: Database) {}

  async listAll(): Promise<PolicyRule[]> {
    return await this.db
      .select()
      .from(policyRules)
      .orderBy(
        asc(policyRules.provider),
        asc(policyRules.submissionType),
        asc(policyRules.submissionId),
        asc(policyRules.kind),
      );
  }

  async find(
    identity: PolicyIdentity,
    kind: PolicyRuleKind,
  ): Promise<PolicyRule | null> {
    const [rule] = await this.db
      .select()
      .from(policyRules)
      .where(
        and(
          eq(policyRules.provider, identity.provider),
          eq(policyRules.submissionType, identity.submissionType),
          eq(policyRules.submissionId, identity.submissionId),
          eq(policyRules.kind, kind),
          eq(policyRules.active, true),
        ),
      )
      .limit(1);
    return rule ?? null;
  }

  /** Like `find`, but also returns a rule someone switched off. */
  async findIncludingInactive(
    identity: PolicyIdentity,
    kind: PolicyRuleKind,
  ): Promise<PolicyRule | null> {
    const [rule] = await this.db
      .select()
      .from(policyRules)
      .where(
        and(
          eq(policyRules.provider, identity.provider),
          eq(policyRules.submissionType, identity.submissionType),
          eq(policyRules.submissionId, identity.submissionId),
          eq(policyRules.kind, kind),
        ),
      )
      .limit(1);
    return rule ?? null;
  }

  /**
   * Creates or replaces the rule. With `ownedBy`, an existing rule is replaced
   * only if, when the write commits, one of those owners still holds it and it is
   * active or was switched off with `restorableReason`; otherwise nothing
   * changes and this returns null.
   */
  async upsert(
    rule: NewPolicyRule,
    {
      ownedBy,
      restorableReason,
    }: { ownedBy?: readonly string[]; restorableReason?: string } = {},
  ): Promise<PolicyRule | null> {
    const [saved] = await this.db
      .insert(policyRules)
      .values({ ...rule, active: true })
      .onConflictDoUpdate({
        target: [
          policyRules.provider,
          policyRules.submissionType,
          policyRules.submissionId,
          policyRules.kind,
        ],
        set: {
          reason: rule.reason ?? null,
          correction: rule.correction ?? null,
          restriction: rule.restriction ?? null,
          createdBy: rule.createdBy ?? null,
          active: true,
          updatedAt: new Date(),
        },
        setWhere:
          ownedBy === undefined
            ? undefined
            : and(
                inArray(policyRules.createdBy, [...ownedBy]),
                or(
                  eq(policyRules.active, true),
                  restorableReason === undefined
                    ? undefined
                    : eq(policyRules.reason, restorableReason),
                ),
              ),
      })
      .returning();
    return saved ?? null;
  }

  /**
   * Switches the rule off; `reason` replaces its reason when given. With
   * `ownedBy`, only a rule one of those owners still holds is switched off.
   */
  async delete(
    identity: PolicyIdentity,
    kind: PolicyRuleKind,
    { reason, ownedBy }: { reason?: string; ownedBy?: readonly string[] } = {},
  ): Promise<boolean> {
    const deleted = await this.db
      .update(policyRules)
      .set({ active: false, updatedAt: new Date(), ...(reason && { reason }) })
      .where(
        and(
          eq(policyRules.provider, identity.provider),
          eq(policyRules.submissionType, identity.submissionType),
          eq(policyRules.submissionId, identity.submissionId),
          eq(policyRules.kind, kind),
          eq(policyRules.active, true),
          ownedBy === undefined
            ? undefined
            : inArray(policyRules.createdBy, [...ownedBy]),
        ),
      )
      .returning({ id: policyRules.id });
    return deleted.length > 0;
  }
}
