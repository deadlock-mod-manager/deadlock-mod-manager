import { asc, eq } from "drizzle-orm";
import type { Database } from "../client";
import { account } from "../schema/auth";

export type AccountLinkRow = {
  providerId: string;
  accountId: string;
};

export class AccountRepository {
  constructor(private readonly db: Database) {}

  async listAccountLinks(userId: string): Promise<AccountLinkRow[]> {
    return this.db
      .select({ providerId: account.providerId, accountId: account.accountId })
      .from(account)
      .where(eq(account.userId, userId))
      .orderBy(asc(account.createdAt));
  }
}
