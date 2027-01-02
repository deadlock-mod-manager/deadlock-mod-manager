import type { FriendsMeV3 } from "@deadlock-mods/shared";
import { toast } from "@deadlock-mods/ui/components/sonner";
import {
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";
import { useShownRef } from "@/hooks/use-shown-ref";
import { hasTokens, onTokenChange } from "@/lib/auth/token";
import i18n from "@/lib/i18n";
import { createLogger } from "@/lib/logger";
import {
  REFETCH_INTERVAL_FRIEND_REQUESTS,
  REFETCH_INTERVAL_FRIENDS_PANEL,
  STALE_TIME_API,
  STALE_TIME_FRIEND_REQUESTS,
  STALE_TIME_POLL,
} from "@/lib/query-constants";
import { dmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
import { syncLoginStatusKey } from "@/lib/sync/sync-client";
import {
  acceptFriendRequest,
  classifyFriendError,
  deleteFriendRequest,
  type FriendErrorKind,
  getFriendsMe,
  isSendFeedbackError,
  listFriendRequests,
  listFriends,
  removeFriend,
  searchFriends,
  sendFriendRequest,
  setSearchable,
  setSharesMods,
} from "./friends-api";
import { friendModsKey } from "./use-friend-mods";
import { squadsKey } from "./use-squads";
import { activeSyncServerUrl } from "./active-sync-server";
import { resetSkinSession } from "./reception";
import { usePersistedStore } from "@/lib/store";

const logger = createLogger("friends");

export const friendsKey = ["dmm", "friends"];
export const friendRequestsKey = ["dmm", "friend-requests"];
export const friendsMeKey = ["dmm", "friends-me"];

export const friendsMeQuery = {
  queryKey: friendsMeKey,
  queryFn: getFriendsMe,
  staleTime: STALE_TIME_POLL,
  retry: false,
  meta: { skipGlobalErrorHandler: true },
};

export const useFriendsMe = () => useQuery(friendsMeQuery);

/** Polls while the friends panel is open, which is while it is mounted. */
export const useFriends = () =>
  useQuery({
    queryKey: friendsKey,
    queryFn: listFriends,
    staleTime: STALE_TIME_POLL,
    refetchInterval: REFETCH_INTERVAL_FRIENDS_PANEL,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });

export const useFriendRequests = () =>
  useQuery({
    queryKey: friendRequestsKey,
    queryFn: listFriendRequests,
    staleTime: STALE_TIME_POLL,
    refetchInterval: REFETCH_INTERVAL_FRIENDS_PANEL,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });

export const useRefreshFriends = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      Promise.all([
        queryClient.refetchQueries({ queryKey: friendsKey }),
        queryClient.refetchQueries({ queryKey: friendRequestsKey }),
        queryClient.refetchQueries({ queryKey: friendModsKey, type: "active" }),
      ]),
    meta: { skipGlobalErrorHandler: true },
  });
};

export const useIncomingRequests = () =>
  useQuery({
    queryKey: friendRequestsKey,
    queryFn: listFriendRequests,
    staleTime: STALE_TIME_FRIEND_REQUESTS,
    refetchInterval: REFETCH_INTERVAL_FRIEND_REQUESTS,
    refetchOnWindowFocus: true,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
    select: (requests) => requests.incoming,
  });

export const useFriendSearch = (query: string | null) =>
  useQuery({
    queryKey: ["dmm", "friend-search", query],
    queryFn: query ? () => searchFriends(query) : skipToken,
    staleTime: STALE_TIME_API,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });

/** Changes a choice the server keeps with the account; its answer is the account's new state. */
const useFriendsMeMutation = (
  mutationFn: (value: boolean) => Promise<FriendsMeV3>,
  failure: string,
) => {
  const queryClient = useQueryClient();
  const shownRef = useShownRef();
  return useMutation({
    mutationFn,
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).warn(failure);
      if (shownRef.current) return;
      toast.error(i18n.t(`friends.errors.${classifyFriendError(error)}`));
    },
    onSuccess: (me) => queryClient.setQueryData(friendsMeKey, me),
  });
};

export const useSetSearchable = () =>
  useFriendsMeMutation(setSearchable, "Changing name search failed");
export const useSetSharesMods = () =>
  useFriendsMeMutation(setSharesMods, "Changing mod sharing failed");

/** Refreshes everything a friend change shows up in, including the friends squad. */
const useFriendMutation = <TVariables, TData>(
  mutationFn: (variables: TVariables) => Promise<TData>,
  shownInline?: (kind: FriendErrorKind) => boolean,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).warn("Friend request failed");
      const kind = classifyFriendError(error);
      if (!shownInline?.(kind)) {
        toast.error(i18n.t(`friends.errors.${kind}`));
      }
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: friendsKey }),
        queryClient.invalidateQueries({ queryKey: friendRequestsKey }),
        queryClient.invalidateQueries({ queryKey: friendModsKey }),
        queryClient.invalidateQueries({
          queryKey: squadsKey(dmmSquadsOrigin()),
        }),
      ]),
  });
};

export const useSendFriendRequest = () =>
  useFriendMutation(sendFriendRequest, isSendFeedbackError);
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
      void queryClient.invalidateQueries({ queryKey: friendsMeKey });
      // Cards read these lists without fetching, so the last account's must not stay.
      void queryClient.resetQueries({ queryKey: friendModsKey });
      if (
        activeSyncServerUrl(usePersistedStore.getState()) === dmmSquadsOrigin()
      ) {
        queryClient.removeQueries({ queryKey: squadsKey(dmmSquadsOrigin()) });
        void resetSkinSession();
      }
    });
  }, [queryClient]);
};
