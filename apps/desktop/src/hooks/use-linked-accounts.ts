import { UnauthorizedError } from "@deadlock-mods/common/client-errors";
import type { LinkableProvider } from "@deadlock-mods/shared/auth";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { startAccountLink } from "@/lib/auth/account-link";
import {
  isAccountLinkPending,
  markAccountLinkPending,
  onAccountLinkPendingChange,
} from "@/lib/auth/account-link-pending";
import { linkedAccountsQuery } from "@/lib/auth/linked-accounts-query";
import { hasTokens, onTokenChange } from "@/lib/auth/token";
import { createLogger } from "@/lib/logger";
import { friendsMeKey } from "@/lib/squads/use-friends";

const logger = createLogger("account-link");

export const useLinkedAccounts = () => {
  const signedIn = useSyncExternalStore(onTokenChange, hasTokens);
  return useQuery({ ...linkedAccountsQuery(), enabled: signedIn });
};

/** Coming back from the browser fires no visibilitychange, so React Query's own focus refetch misses a lost deep link. */
const useRefetchLinksOnFocus = (enabled: boolean) => {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    const refetch = () => {
      void queryClient.refetchQueries({
        queryKey: linkedAccountsQuery().queryKey,
      });
      void queryClient.refetchQueries({ queryKey: friendsMeKey });
    };
    window.addEventListener("focus", refetch);
    return () => window.removeEventListener("focus", refetch);
  }, [enabled, queryClient]);
};

export const useAccountLinkPending = (provider: LinkableProvider): boolean => {
  const pending = useSyncExternalStore(onAccountLinkPendingChange, () =>
    isAccountLinkPending(provider),
  );
  useRefetchLinksOnFocus(pending);
  return pending;
};

export const useStartAccountLink = () => {
  const { t } = useTranslation();
  const userId = useLinkedAccounts().data?.userId ?? null;

  const start = useMutation({
    mutationFn: async (provider: LinkableProvider) => {
      if (userId === null) {
        throw new UnauthorizedError("Not signed in to DMM");
      }
      await startAccountLink(provider, userId);
    },
    meta: { skipGlobalErrorHandler: true },
    onSuccess: (_, provider) => markAccountLinkPending(provider),
    onError: (error) => {
      logger.withError(error).warn("Failed to start an account link");
      toast.error(t("accountLink.openFailed"));
    },
  });

  return { start, ready: userId !== null };
};
