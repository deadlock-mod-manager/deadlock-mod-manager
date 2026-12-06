import type { Squad } from "@deadlock-mods/shared";

/** Presence fields change on every poll, so only published loadout revisions count. */
const loadoutRevisions = (squads: readonly Squad[]): string =>
  squads
    .flatMap((squad) =>
      squad.members.map(
        (member) =>
          `${squad.id}:${member.steamId}:${member.loadout?.revision ?? "none"}`,
      ),
    )
    .sort()
    .join("|");

/** Calls `onChange` when a later squads response publishes, changes or withdraws a loadout. */
export const watchFriendLoadouts = (onChange: () => void) => {
  let seen: string | null = null;
  return (squads: readonly Squad[]): void => {
    const next = loadoutRevisions(squads);
    if (seen !== null && next !== seen) onChange();
    seen = next;
  };
};
