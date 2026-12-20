import { linkableProviderSchema } from "@deadlock-mods/shared/auth";

type LinkedAccounts = (userId: string) => Promise<{ providerId: string }[]>;

export const oneAccountPerProvider =
  (linkedAccounts: LinkedAccounts) =>
  async (newAccount: { userId: string; providerId: string }) => {
    if (!linkableProviderSchema.safeParse(newAccount.providerId).success) {
      return;
    }
    const links = await linkedAccounts(newAccount.userId);
    if (links.some((link) => link.providerId === newAccount.providerId)) {
      return false;
    }
  };
