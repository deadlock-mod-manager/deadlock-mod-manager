import { and, eq } from "drizzle-orm";
import type { Database } from "../client";
import {
  type ModLicense,
  modLicenses,
  type NewModLicense,
} from "../schema/mod-licenses";
import type { PolicyIdentity } from "./policy-rule.repository";

export class ModLicenseRepository {
  constructor(private readonly db: Database) {}

  async find(identity: PolicyIdentity): Promise<ModLicense | null> {
    const [license] = await this.db
      .select()
      .from(modLicenses)
      .where(
        and(
          eq(modLicenses.provider, identity.provider),
          eq(modLicenses.submissionType, identity.submissionType),
          eq(modLicenses.submissionId, identity.submissionId),
        ),
      )
      .limit(1);
    return license ?? null;
  }

  async upsert(license: NewModLicense): Promise<ModLicense> {
    const [saved] = await this.db
      .insert(modLicenses)
      .values(license)
      .onConflictDoUpdate({
        target: [
          modLicenses.provider,
          modLicenses.submissionType,
          modLicenses.submissionId,
        ],
        set: { ...license, updatedAt: new Date() },
      })
      .returning();
    return saved;
  }
}
