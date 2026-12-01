import { toast } from "@deadlock-mods/ui/components/sonner";
import {
  type QueryKey,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import i18n from "@/lib/i18n";
import { createLogger } from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import { useSyncLogout } from "@/lib/sync/use-sync-auth";
import {
  classifySquadError,
  createSquad,
  createSquadInvite,
  deleteSquad,
  joinSquad,
  kickSquadMember,
  leaveSquad,
  listSquads,
  updateProfile,
} from "./squads-api";

const logger = createLogger("squads");

const SQUADS_POLL_INTERVAL_MS = 30_000;

const squadsKey = (serverOrigin: string): QueryKey => [
  "sync",
  "squads",
  serverOrigin,
];

/** Polls while the component using it is mounted, so it stops when the Squads page closes. */
export const useSquads = (serverOrigin: string) =>
  useQuery({
    queryKey: squadsKey(serverOrigin),
    queryFn: () => listSquads(serverOrigin),
    refetchInterval: SQUADS_POLL_INTERVAL_MS,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });

const useSquadMutation = <TVariables, TData>(
  serverOrigin: string,
  mutationFn: (serverOrigin: string, variables: TVariables) => Promise<TData>,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: TVariables) => mutationFn(serverOrigin, variables),
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).warn("Squad request failed");
      toast.error(i18n.t(`squads.errors.${classifySquadError(error)}`));
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: squadsKey(serverOrigin) }),
  });
};

export const useCreateSquad = (serverOrigin: string) =>
  useSquadMutation(serverOrigin, createSquad);

export const useJoinSquad = (serverOrigin: string) =>
  useSquadMutation(serverOrigin, joinSquad);

export const useCreateInvite = (serverOrigin: string, squadId: string) =>
  useSquadMutation(
    serverOrigin,
    (origin, input: Parameters<typeof createSquadInvite>[2]) =>
      createSquadInvite(origin, squadId, input),
  );

export const useLeaveSquad = (serverOrigin: string) =>
  useSquadMutation(serverOrigin, leaveSquad);

export const useDeleteSquad = (serverOrigin: string) =>
  useSquadMutation(serverOrigin, deleteSquad);

export const useKickMember = (serverOrigin: string, squadId: string) =>
  useSquadMutation(serverOrigin, (origin, steamId: string) =>
    kickSquadMember(origin, squadId, steamId),
  );

/** Sends the name squad members see, and remembers it was sent to this server. */
export const sendDisplayName = async (
  serverOrigin: string,
  displayName: string,
): Promise<void> => {
  await updateProfile(serverOrigin, { displayName });
  const state = usePersistedStore.getState();
  if (state.syncServerUrl === serverOrigin) {
    state.setSyncDisplayName(displayName);
  }
};

export const useUpdateDisplayName = (serverOrigin: string) =>
  useSquadMutation(serverOrigin, sendDisplayName);

/** Signs out of one server and drops what was cached from it. */
export const useSquadsSignOut = () => {
  const queryClient = useQueryClient();
  const { mutateAsync } = useSyncLogout();
  return async (serverOrigin: string): Promise<void> => {
    try {
      await mutateAsync(serverOrigin);
    } catch (error) {
      logger
        .withMetadata({ origin: serverOrigin })
        .withError(error)
        .warn("Could not sign out of the sync server");
    } finally {
      queryClient.removeQueries({ queryKey: squadsKey(serverOrigin) });
    }
  };
};
