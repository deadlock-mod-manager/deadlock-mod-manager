import {
  ACCOUNT_ROUTES,
  type AccountLinksResponse,
  accountLinksResponseSchema,
} from "@deadlock-mods/shared";
import { queryOptions } from "@tanstack/react-query";
import { STALE_TIME_POLL } from "@/lib/query-constants";
import { dmmRequest } from "@/lib/sync/dmm-squads-backend";
import { endAccountLinkPending } from "./account-link-pending";

const fetchLinkedAccounts = async (): Promise<AccountLinksResponse> => {
  const response = await dmmRequest(
    "GET",
    ACCOUNT_ROUTES.links,
    accountLinksResponseSchema,
  );
  for (const { provider } of response.links) endAccountLinkPending(provider);
  return response;
};

export const linkedAccountsQuery = () =>
  queryOptions({
    queryKey: ["dmm", "account-links"],
    queryFn: fetchLinkedAccounts,
    staleTime: STALE_TIME_POLL,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });
