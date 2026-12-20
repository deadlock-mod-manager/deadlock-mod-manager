import { NotFoundError } from "@deadlock-mods/common/client-errors";
import { USER_LOOKUP_WINDOW_MS } from "@deadlock-mods/shared";
import { toast } from "@deadlock-mods/ui/components/sonner";
import {
  type QueryKey,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import i18n from "@/lib/i18n";
import { REFETCH_INTERVAL_SQUADS } from "@/lib/query-constants";
import { createLogger } from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import { syncServerInfoKey } from "@/lib/sync/sync-client";
import { useSyncLogout } from "@/lib/sync/use-sync-auth";
import { resetSkinSession } from "./reception";
import { activeSyncServerUrl } from "./active-sync-server";
import { acceptInvitation } from "./accept-invitation";
import {
  addSquadPick,
  classifySquadError,
  createSquad,
  createSquadInvite,
  declineFriendInvitation,
  deleteSquad,
  getOwnProfile,
  inviteSteamFriends,
  joinSquad,
  kickSquadMember,
  leaveSquad,
  listIncomingInvitations,
  listSquads,
  lookupSquadUsers,
  removeSquadPick,
  revokeFriendInvitation,
  setSquadSharesSkins,
  updateProfile,
  updateSquadPickNote,
} from "./squads-api";

const logger = createLogger("squads");

export const squadsKey = (serverOrigin: string): QueryKey => [
  "sync",
  "squads",
  serverOrigin,
];

export const squadsQuery = (serverOrigin: string) =>
  queryOptions({
    queryKey: squadsKey(serverOrigin),
    queryFn: () => listSquads(serverOrigin),
    staleTime: REFETCH_INTERVAL_SQUADS,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });

export const useSquads = (
  serverOrigin: string,
  { enabled = true }: { enabled?: boolean } = {},
) =>
  useQuery({
    ...squadsQuery(serverOrigin),
    enabled,
    refetchInterval: REFETCH_INTERVAL_SQUADS,
  });

/** Pending only for a check the user asked for; `isFetching` would also flicker on every poll. */
export const useRecheckSyncServer = (serverOrigin: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      Promise.all([
        queryClient.refetchQueries({
          queryKey: syncServerInfoKey(serverOrigin),
        }),
        queryClient.invalidateQueries({ queryKey: squadsKey(serverOrigin) }),
      ]),
  });
};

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

export const useSetSquadSharing = (serverOrigin: string) =>
  useSquadMutation(
    serverOrigin,
    (
      origin,
      { squadId, sharesSkins }: { squadId: string; sharesSkins: boolean },
    ) => setSquadSharesSkins(origin, squadId, sharesSkins),
  );

export const useAddSquadPick = (serverOrigin: string, squadId: string) =>
  useSquadMutation(
    serverOrigin,
    (origin, input: Parameters<typeof addSquadPick>[2]) =>
      addSquadPick(origin, squadId, input),
  );

export const useRemoveSquadPick = (serverOrigin: string, squadId: string) =>
  useSquadMutation(serverOrigin, (origin, remoteId: string) =>
    removeSquadPick(origin, squadId, remoteId),
  );

export const useUpdateSquadPickNote = (serverOrigin: string, squadId: string) =>
  useSquadMutation(
    serverOrigin,
    (origin, { remoteId, note }: { remoteId: string; note: string | null }) =>
      updateSquadPickNote(origin, squadId, remoteId, { note }),
  );

export const useInviteSteamFriends = (serverOrigin: string, squadId: string) =>
  useSquadMutation(serverOrigin, (origin, steamIds: string[]) =>
    inviteSteamFriends(origin, squadId, { steamIds }),
  );

export const useRevokeFriendInvitation = (
  serverOrigin: string,
  squadId: string,
) =>
  useSquadMutation(serverOrigin, (origin, steamId: string) =>
    revokeFriendInvitation(origin, squadId, steamId),
  );

/** Nested under `squadsKey`, so every squad change refetches it too. */
const incomingInvitationsKey = (serverOrigin: string): QueryKey => [
  ...squadsKey(serverOrigin),
  "invitations",
];

/** Older servers have no such route; their error means no invitations. */
export const useIncomingInvitations = (serverOrigin: string) =>
  useQuery({
    queryKey: incomingInvitationsKey(serverOrigin),
    queryFn: () => listIncomingInvitations(serverOrigin),
    refetchInterval: REFETCH_INTERVAL_SQUADS,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });

export const useAcceptFriendInvitation = (serverOrigin: string) =>
  useSquadMutation(serverOrigin, acceptInvitation);

export const useDeclineFriendInvitation = (serverOrigin: string) =>
  useSquadMutation(serverOrigin, declineFriendInvitation);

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

const MAX_OWN_PROFILE_RETRIES = 2;

/** Older servers answer 404, which leaves no data; other failures are retried. */
export const ownProfileQuery = (serverOrigin: string) =>
  queryOptions({
    queryKey: [...squadsKey(serverOrigin), "me"],
    queryFn: () => getOwnProfile(serverOrigin),
    retry: (failureCount, error) =>
      failureCount < MAX_OWN_PROFILE_RETRIES &&
      !(error instanceof NotFoundError),
    meta: { skipGlobalErrorHandler: true },
  });

export const useOwnProfile = (serverOrigin: string) =>
  useQuery(ownProfileQuery(serverOrigin));

export const useSetDiscoverable = (serverOrigin: string) =>
  useSquadMutation(serverOrigin, (origin, discoverable: boolean) =>
    updateProfile(origin, { discoverable }),
  );

/**
 * Kept apart from `squadsKey`, whose invalidation after every squad change would spend the server's hourly lookup budget.
 * Held for the server's window, so a refetch finds the budget renewed instead of cutting the list short.
 */
export const useSquadUsers = (
  serverOrigin: string,
  steamIds: readonly string[],
  enabled: boolean,
) =>
  useQuery({
    queryKey: ["sync", "squad-users", serverOrigin, steamIds],
    queryFn: () => lookupSquadUsers(serverOrigin, steamIds),
    enabled: enabled && steamIds.length > 0,
    staleTime: USER_LOOKUP_WINDOW_MS,
    gcTime: USER_LOOKUP_WINDOW_MS,
    retry: false,
    refetchOnWindowFocus: false,
    meta: { skipGlobalErrorHandler: true },
  });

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
      if (serverOrigin === activeSyncServerUrl(usePersistedStore.getState())) {
        void resetSkinSession();
      }
    }
  };
};
