import { useFriendModsSync } from "@/lib/squads/use-friend-mods";
import { useDmmSquadsLoginSync } from "@/lib/squads/use-friends";
import { usePublishMods } from "@/lib/squads/use-publish-mods";

/** Background work for friends, which work with Squads off too. */
export const FriendsRuntime = () => {
  useDmmSquadsLoginSync();
  usePublishMods();
  useFriendModsSync();
  return null;
};
