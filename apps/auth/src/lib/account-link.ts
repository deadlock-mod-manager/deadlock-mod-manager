import {
  ACCOUNT_LINK_START_PATH,
  ACCOUNT_LINKED_DEEP_LINK,
  type AccountLinkResult,
  accountLinkStartResponseSchema,
  type LinkableProvider,
} from "@deadlock-mods/shared/auth";
import { z } from "zod";

export const PROVIDER_LABELS = {
  steam: "Steam",
  discord: "Discord",
} satisfies Record<LinkableProvider, string>;

const errorBodySchema = z.object({ code: z.string().optional() });

export type AccountLinkStartResult =
  | { ok: true; url: string }
  | { ok: false; code: string | undefined };

export async function startAccountLink(
  provider: LinkableProvider,
  expectedUserId: string,
): Promise<AccountLinkStartResult> {
  const response = await fetch(ACCOUNT_LINK_START_PATH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider, expectedUserId }),
    credentials: "include",
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    return { ok: false, code: errorBodySchema.safeParse(body).data?.code };
  }
  const parsed = accountLinkStartResponseSchema.safeParse(body);
  return parsed.success
    ? { ok: true, url: parsed.data.url }
    : { ok: false, code: undefined };
}

export const currentLocationPath = () =>
  `${window.location.pathname}${window.location.search}`;

export const accountLinkedDeepLink = (
  provider: LinkableProvider,
  result: AccountLinkResult,
) => `${ACCOUNT_LINKED_DEEP_LINK}?${new URLSearchParams({ provider, result })}`;
