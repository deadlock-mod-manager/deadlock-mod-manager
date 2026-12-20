import { z } from "zod";

export const accountProviderSchema = z.enum([
  "steam",
  "discord",
  "github",
  "credential",
]);
export type AccountProvider = z.infer<typeof accountProviderSchema>;

export const ACCOUNT_ROUTES = {
  links: "/v2/account/links",
} as const;

export const accountLinkSchema = z.object({
  provider: accountProviderSchema,
  accountId: z.string().min(1).max(64),
});
export type AccountLink = z.infer<typeof accountLinkSchema>;

export const accountLinksResponseSchema = z.object({
  userId: z.string().min(1).max(64),
  links: z.array(accountLinkSchema),
});
export type AccountLinksResponse = z.infer<typeof accountLinksResponseSchema>;
