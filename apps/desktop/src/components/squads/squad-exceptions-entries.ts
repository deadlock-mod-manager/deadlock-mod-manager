import { groupModsByHero, type HeroSelectableMod } from "@/lib/mods/hero-mods";
import { memberLabel } from "@/lib/squads/member-label";
import { parseDismissedKey } from "@/lib/squads/reconcile";
import { useSquads } from "@/lib/squads/use-squads";
import { usePersistedStore } from "@/lib/store";
import { memberReceptionKey } from "@/lib/store/slices/squads";
import { useSquadsSession } from "./squads-session-context";

/** The name of the skin on a hero in the active profile, skipping `except` (a friend's skin on its way). */
export const activeSkinName = (
  localMods: HeroSelectableMod[],
  heroKey: string,
  except?: string,
): string | null =>
  groupModsByHero(localMods, { includeExtras: false, hidden: new Set() })
    .get(heroKey)
    ?.activeSkins.find((mod) => mod.remoteId !== except)?.name ?? null;

/** Every lasting choice about friends' skins: kept heroes, skins never worn, and friends set to Off. */
export const useSquadExceptions = () => {
  const { serverOrigin } = useSquadsSession();
  const kept = usePersistedStore((state) => state.keepOwnSkinHeroes);
  const dismissed = usePersistedStore((state) => state.dismissedFriendSkins);
  const memberReception = usePersistedStore((state) => state.memberReception);
  const { data: squads = [] } = useSquads(serverOrigin);

  const names = new Map(
    squads.flatMap((squad) =>
      squad.members.map((member) => [member.steamId, memberLabel(member)]),
    ),
  );
  const refused = Object.keys(dismissed).flatMap((key) => {
    const parts = parseDismissedKey(key);
    return parts
      ? [{ key, ...parts, memberName: names.get(parts.memberId) ?? null }]
      : [];
  });

  const offSquads = new Map<string, string[]>();
  for (const squad of squads) {
    for (const member of squad.members) {
      const key = memberReceptionKey(squad.id, member.steamId);
      if (memberReception[key] !== "ignore") continue;
      offSquads.set(member.steamId, [
        ...(offSquads.get(member.steamId) ?? []),
        squad.id,
      ]);
    }
  }
  const off = [...offSquads].map(([steamId, squadIds]) => ({
    steamId,
    squadIds,
    name: names.get(steamId) ?? steamId,
  }));

  return { kept, refused, off };
};
