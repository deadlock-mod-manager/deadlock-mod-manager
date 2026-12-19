import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { hasTokens, onTokenChange } from "@/lib/auth/token";
import i18n from "@/lib/i18n";
import { createLogger } from "@/lib/logger";
import { REFETCH_INTERVAL_SQUADS } from "@/lib/query-constants";
import { dmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
import { syncLoginStatusKey } from "@/lib/sync/sync-client";
import {
  acceptFriendRequest,
  deleteFriendRequest,
  listFriendRequests,
  listFriends,
  removeFriend,
  sendFriendRequest,
} from "./friends-api";
import { classifySquadError } from "./squads-api";
import { squadsKey } from "./use-squads";
import { activeSyncServerUrl } from "./active-sync-server";
import { resetSkinSession } from "./reception";
import { usePersistedStore } from "@/lib/store";

const logger = createLogger("friends");

const friendsKey = ["dmm", "friends"];
const friendRequestsKey = ["dmm", "friend-requests"];

/** Polls while the friends panel is open, which is while it is mounted. */
export const useFriends = () =>
  useQuery({
    queryKey: friendsKey,
    queryFn: listFriends,
    refetchInterval: REFETCH_INTERVAL_SQUADS,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });

export const useFriendRequests = (enabled: boolean) =>
  useQuery({
    queryKey: friendRequestsKey,
    queryFn: listFriendRequests,
    enabled,
    refetchInterval: REFETCH_INTERVAL_SQUADS,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });

/** Refreshes everything a friend change shows up in, including the friends squad. */
const useFriendMutation = <TVariables, TData>(
  mutationFn: (variables: TVariables) => Promise<TData>,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).warn("Friend request failed");
      toast.error(i18n.t(`friends.errors.${classifySquadError(error)}`));
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: friendsKey }),
        queryClient.invalidateQueries({ queryKey: friendRequestsKey }),
        queryClient.invalidateQueries({
          queryKey: squadsKey(dmmSquadsOrigin()),
        }),
      ]),
  });
};

export const useSendFriendRequest = () => useFriendMutation(sendFriendRequest);
export const useAcceptFriendRequest = () =>
  useFriendMutation(acceptFriendRequest);
export const useDeleteFriendRequest = () =>
  useFriendMutation(deleteFriendRequest);
export const useRemoveFriend = () => useFriendMutation(removeFriend);

/** Signing in or out of DMM changes whether the DMM Squads backend counts as signed in; token refreshes do not. */
export const useDmmSquadsLoginSync = () => {
  const queryClient = useQueryClient();
  useEffect(() => {
    let signedIn = hasTokens();
    return onTokenChange((nowSignedIn) => {
      if (nowSignedIn === signedIn) return;
      signedIn = nowSignedIn;
      void queryClient.invalidateQueries({
        queryKey: syncLoginStatusKey(dmmSquadsOrigin()),
      });
      void queryClient.invalidateQueries({ queryKey: friendsKey });
      void queryClient.invalidateQueries({ queryKey: friendRequestsKey });
      if (
        activeSyncServerUrl(usePersistedStore.getState()) === dmmSquadsOrigin()
      ) {
        queryClient.removeQueries({ queryKey: squadsKey(dmmSquadsOrigin()) });
        void resetSkinSession();
      }
    });
  }, [queryClient]);
};
