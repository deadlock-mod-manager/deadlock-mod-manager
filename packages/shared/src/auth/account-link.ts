import { z } from "zod";

export const DESKTOP_CLIENT_ID = "deadlockmods-desktop";
export const WWW_CLIENT_ID = "deadlockmods-www";

export const linkableProviderSchema = z.enum(["steam", "discord"]);
export type LinkableProvider = z.infer<typeof linkableProviderSchema>;

export const ACCOUNT_LINK_START_PATH = "/api/auth/dmm-link/start";
export const ACCOUNT_LINK_PAGE = "/link";
export const ACCOUNT_LINK_DONE_PAGE = "/link/done";
/** Deep link the done page opens so the desktop refetches its linked accounts. */
export const ACCOUNT_LINKED_DEEP_LINK = "deadlock-mod-manager://auth/linked";

export const accountLinkStartInputSchema = z.object({
  provider: linkableProviderSchema,
  expectedUserId: z.string().min(1).max(64),
});

export const accountLinkStartResponseSchema = z.object({
  url: z.string().url(),
});

/** Query of the page the desktop opens: which provider to add, and which DMM user must be signed in. */
export const accountLinkPageSearchSchema = z.object({
  provider: linkableProviderSchema,
  expect: z.string().min(1).max(64),
});

export const accountLinkResultSchema = z.enum([
  "linked",
  "conflict",
  "alreadyLinked",
  "cancelled",
  "expired",
  "failed",
]);
export type AccountLinkResult = z.infer<typeof accountLinkResultSchema>;

/** Error codes the start endpoint and the provider callbacks send back, by what the user can do about them. */
export const ACCOUNT_LINK_ERROR_CODES = {
  wrongAccount: "wrong_account",
  providerAlreadyLinked: "provider_already_linked",
  accountLinkedToOtherUser: "account_already_linked_to_different_user",
  sessionEnded: "link_session_ended",
} as const;

const EXPIRED_CODES = new Set([
  "state_mismatch",
  "state_not_found",
  "state_invalid",
  "state_security_mismatch",
  "openid_nonce_expired",
]);

export const classifyAccountLinkError = (code: string): AccountLinkResult => {
  if (code === ACCOUNT_LINK_ERROR_CODES.accountLinkedToOtherUser) {
    return "conflict";
  }
  if (code === ACCOUNT_LINK_ERROR_CODES.providerAlreadyLinked) {
    return "alreadyLinked";
  }
  if (code === "access_denied") return "cancelled";
  if (EXPIRED_CODES.has(code)) return "expired";
  return "failed";
};
