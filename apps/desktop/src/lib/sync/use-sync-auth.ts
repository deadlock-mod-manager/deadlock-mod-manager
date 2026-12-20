import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { REFETCH_INTERVAL_SQUADS } from "@/lib/query-constants";
import { squadsBackend as backend } from "./squads-backends";
import { syncLoginStatusKey, syncServerInfoKey } from "./sync-client";

export {
  type SyncLoginResult,
  subscribeSyncLoginResults,
} from "./sync-login-listener";

export const syncLoginStatusQuery = (serverOrigin: string) =>
  queryOptions({
    queryKey: syncLoginStatusKey(serverOrigin),
    queryFn: () => backend.loginStatus(serverOrigin),
  });

export const useSyncLoginStatus = (
  serverOrigin: string,
  { enabled = true }: { enabled?: boolean } = {},
) => useQuery({ ...syncLoginStatusQuery(serverOrigin), enabled });

export const useSyncServerInfo = (serverOrigin: string) =>
  useQuery({
    queryKey: syncServerInfoKey(serverOrigin),
    queryFn: () => backend.info(serverOrigin),
    refetchInterval: REFETCH_INTERVAL_SQUADS,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });

/** Opens the server's Steam sign-in page; the result arrives later through `subscribeSyncLoginResults`. */
export const useSyncLogin = () => useMutation({ mutationFn: backend.signIn });

export const useSyncLogout = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: backend.signOut,
    onSettled: (_data, _error, serverOrigin) =>
      queryClient.invalidateQueries({
        queryKey: syncLoginStatusKey(serverOrigin),
      }),
  });
};
