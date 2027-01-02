import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import {
  REFETCH_INTERVAL_FRIEND_MODS,
  STALE_TIME_FRIEND_MODS,
} from "@/lib/query-constants";
import { listFriendMods } from "./friends-api";
import { type FriendModUser, friendsByMod } from "./shared-mods";

export const friendModsKey = ["dmm", "friend-mods"];

const NO_USERS: readonly FriendModUser[] = [];

const friendModsQuery = {
  queryKey: friendModsKey,
  queryFn: async () => {
    const { friends } = await listFriendMods();
    return { friends, byMod: friendsByMod(friends) };
  },
  staleTime: STALE_TIME_FRIEND_MODS,
  retry: false,
  meta: { skipGlobalErrorHandler: true },
};

/** The mods of every friend who shares them. */
export const useFriendMods = () => {
  const { isAuthenticated } = useAuth();
  return useQuery({ ...friendModsQuery, enabled: isAuthenticated });
};

/** What one friend shares; undefined when they don't share their mods. */
export const useSharedModsOf = (userId: string | undefined) => {
  const { isAuthenticated } = useAuth();
  return useQuery({
    ...friendModsQuery,
    enabled: isAuthenticated,
    select: ({ friends }) => friends.find((friend) => friend.userId === userId),
  }).data;
};

/** Keeps the lists loaded while the app is open. */
export const useFriendModsSync = () => {
  const { isAuthenticated } = useAuth();
  useQuery({
    ...friendModsQuery,
    enabled: isAuthenticated,
    refetchInterval: REFETCH_INTERVAL_FRIEND_MODS,
  });
};

/**
 * The friends who use a mod. Only reads what `useFriendModsSync` loaded, so a page
 * of mod cards never sends requests of its own.
 */
export const useModFriends = (
  remoteId: string | undefined,
): readonly FriendModUser[] => {
  const { data } = useQuery({
    ...friendModsQuery,
    enabled: false,
    select: ({ byMod }) =>
      (remoteId ? byMod.get(remoteId) : undefined) ?? NO_USERS,
  });
  return data ?? NO_USERS;
};
