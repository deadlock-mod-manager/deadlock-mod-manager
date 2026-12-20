import { AccountRepository, db } from "@deadlock-mods/database";
import {
  ACCOUNT_ROUTES,
  type AccountLink,
  accountLinksResponseSchema,
  accountProviderSchema,
} from "@deadlock-mods/shared";
import { protectedProcedure } from "../../lib/orpc";

const accounts = new AccountRepository(db);

export const accountsRouter = {
  listAccountLinks: protectedProcedure
    .route({ method: "GET", path: ACCOUNT_ROUTES.links })
    .output(accountLinksResponseSchema)
    .handler(async ({ context }) => {
      const userId = context.session.user.id;
      const rows = await accounts.listAccountLinks(userId);
      const links = rows.flatMap((row): AccountLink[] => {
        const provider = accountProviderSchema.safeParse(row.providerId);
        return provider.success
          ? [{ provider: provider.data, accountId: row.accountId }]
          : [];
      });
      return { userId, links };
    }),
};
