import type { AccountLinksResponse } from "@deadlock-mods/shared";
import {
  type AccountLinkResult,
  accountLinkResultSchema,
  type LinkableProvider,
  linkableProviderSchema,
} from "@deadlock-mods/shared/auth";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";
import { queryClient } from "@/lib/client";
import i18n from "@/lib/i18n";
import { createLogger } from "@/lib/logger";
import {
  friendRequestsKey,
  friendsKey,
  friendsMeKey,
} from "@/lib/squads/use-friends";
import { squadsKey } from "@/lib/squads/use-squads";
import { dmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
import { syncLoginStatusKey } from "@/lib/sync/sync-client";
import {
  endAccountLinkPending,
  isAccountLinkPending,
} from "./account-link-pending";
import { ACCOUNT_PROVIDER_NAMES } from "./account-provider-names";
import { linkedAccountsQuery } from "./linked-accounts-query";
import { initiateOIDCLogin } from "./oidc";
import { clearTokens } from "./token";

const logger = createLogger("account-link");

interface AccountLinkResultPayload {
  provider: string | null;
  result: string | null;
}

const refreshAccountQueries = () => {
  const origin = dmmSquadsOrigin();
  for (const queryKey of [
    ["oidc-session"],
    friendsKey,
    friendsMeKey,
    friendRequestsKey,
    syncLoginStatusKey(origin),
    squadsKey(origin),
  ]) {
    void queryClient.invalidateQueries({ queryKey });
  }
};

const refetchLinks = async (): Promise<AccountLinksResponse | null> => {
  try {
    return await queryClient.fetchQuery({
      ...linkedAccountsQuery(),
      staleTime: 0,
    });
  } catch (error) {
    logger.withError(error).warn("Failed to refetch linked accounts");
    return null;
  }
};

/** The account the provider already belongs to is usually the user's real one. */
const switchToOwningAccount = async () => {
  try {
    await clearTokens();
    queryClient.setQueryData(["oidc-session"], null);
    queryClient.removeQueries({ queryKey: linkedAccountsQuery().queryKey });
    void queryClient.invalidateQueries({ queryKey: ["feature-flags"] });
    await initiateOIDCLogin({ prompt: "login" });
  } catch (error) {
    logger.withError(error).error("Failed to switch to the linked account");
    toast.error(i18n.t("accountLink.switchFailed"));
  }
};

const showResult = (
  provider: LinkableProvider,
  result: AccountLinkResult,
  links: AccountLinksResponse | null,
) => {
  const options = { provider: ACCOUNT_PROVIDER_NAMES[provider] };
  // Linking again answers an open conflict, so its result replaces it.
  const id = `account-link:${provider}`;
  switch (result) {
    case "linked":
      if (links?.links.some((link) => link.provider === provider)) {
        toast.success(i18n.t("accountLink.linked", options), { id });
      } else {
        logger
          .withMetadata({ provider })
          .warn("Link result not confirmed by the linked accounts");
      }
      return;
    case "conflict":
      toast.error(i18n.t("accountLink.conflict.title", options), {
        id,
        description: i18n.t("accountLink.conflict.description", options),
        duration: Number.POSITIVE_INFINITY,
        action: {
          label: i18n.t("accountLink.conflict.switch"),
          onClick: () => void switchToOwningAccount(),
        },
      });
      return;
    case "alreadyLinked":
      toast.info(i18n.t("accountLink.alreadyLinked", options), { id });
      return;
    case "cancelled":
      toast.info(i18n.t("accountLink.cancelled", options), { id });
      return;
    case "expired":
      toast.error(i18n.t("accountLink.expired", options), { id });
      return;
    case "failed":
      toast.error(
        i18n.t(
          provider === "discord"
            ? "accountLink.failedDiscord"
            : "accountLink.failed",
          options,
        ),
        { id },
      );
      return;
  }
};

/** Any web page can open the deep link, so it only triggers a refetch; results show only for a link this app started, and the linked accounts decide what succeeded. */
const handleResult = async (payload: AccountLinkResultPayload) => {
  const provider = linkableProviderSchema.safeParse(payload.provider);
  const result = accountLinkResultSchema.safeParse(payload.result);
  const wasPending = provider.success && isAccountLinkPending(provider.data);
  refreshAccountQueries();
  const links = await refetchLinks();
  if (!provider.success || !result.success || !wasPending) return;
  endAccountLinkPending(provider.data);
  showResult(provider.data, result.data, links);
};

export const useAccountLinkListener = () => {
  useEffect(() => {
    const unlisten = listen<AccountLinkResultPayload>(
      "account-link-result",
      (event) => void handleResult(event.payload),
    );
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, []);
};
