import { type FriendMods, MAX_SHARED_MODS } from "@deadlock-mods/shared";
import { type BuildLoadoutInput, isCatalogMod } from "./build-loadout";

export type SharedModsInput = Pick<
  BuildLoadoutInput,
  "friendPlacedModIds" | "displacedMods"
> & { mods: readonly { remoteId: string }[] };

/**
 * The catalog mods friends see: the user's own choice, so skins a friend put on stay out and the
 * ones they replaced stay in. Sorted, so an unchanged library gives the same list.
 */
export const sharedModIds = ({
  mods,
  friendPlacedModIds,
  displacedMods,
}: SharedModsInput): string[] => {
  const ids = [
    ...mods.filter((mod) => !friendPlacedModIds.has(mod.remoteId)),
    ...displacedMods,
  ].map((mod) => mod.remoteId);
  return [...new Set(ids)]
    .filter(isCatalogMod)
    .sort()
    .slice(0, MAX_SHARED_MODS);
};

export type FriendModUser = Pick<FriendMods, "userId" | "name" | "avatarUrl">;

/** The friends who use each mod, by remote ID. */
export const friendsByMod = (
  friends: readonly FriendMods[],
): Map<string, FriendModUser[]> => {
  const users = new Map<string, FriendModUser[]>();
  for (const { userId, name, avatarUrl, remoteIds } of friends) {
    for (const remoteId of new Set(remoteIds)) {
      const entry = users.get(remoteId) ?? [];
      entry.push({ userId, name, avatarUrl });
      users.set(remoteId, entry);
    }
  }
  return users;
};
