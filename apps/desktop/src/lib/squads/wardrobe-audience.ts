import { normalizeHero, type SquadMember } from "@deadlock-mods/shared";
import { type BuildLoadoutInput, buildLoadout } from "./build-loadout";
import { loadoutSkins } from "./loadout-skins";
import { heroTier, TIER_RANK } from "./main-priorities";
import { memberLabel } from "./member-label";
import { memberMains } from "./member-mains";
import type {
  OutrankedFriend,
  WardrobeAudience,
  WardrobeAudienceInput,
} from "./wardrobe.types";

export const wardrobeSkinSharing = (
  input: BuildLoadoutInput,
  hero: string,
  remoteId: string,
) =>
  loadoutSkins(buildLoadout(input).loadout).some(
    (skin) => skin.hero === hero && skin.mod.remoteId === remoteId,
  )
    ? "shared"
    : "localOnly";

const sharesSkinFor = (member: SquadMember, hero: string) =>
  member.sharesSkins &&
  (member.loadout?.loadout.heroes ?? []).some(
    (entry) =>
      (normalizeHero(entry.heroKey) ?? entry.heroKey) === hero &&
      entry.mods.length > 0,
  );

const memberRank = (member: SquadMember, hero: string) =>
  TIER_RANK[
    memberMains(member.mains, member.mainPriorities).find(
      (main) => main.hero === hero,
    )?.tier ?? "default"
  ];

/**
 * Friends in squads the user shares in get the user's skin on the hero unless
 * another member there shares one for it at a higher tier. Each friend's own
 * reception settings are not visible, so this is what they would get.
 */
export const wardrobeAudience = ({
  hero,
  roster,
  shareSkins,
  look,
  squads,
  selfSteamId,
}: WardrobeAudienceInput): WardrobeAudience => {
  if (roster.heroes.length > 0 && !roster.heroes.includes(hero)) {
    return { kind: "private" };
  }
  if (!shareSkins) return { kind: "notSharing" };
  if (look !== "shared") return { kind: look };
  if (!squads || !selfSteamId) return { kind: "shared" };

  const ownRank = TIER_RANK[heroTier(roster.priorities, hero)];
  const friends = new Map<string, { name: string; by: string | null }>();
  for (const squad of squads) {
    const self = squad.members.find((member) => member.steamId === selfSteamId);
    if (!self?.sharesSkins) continue;
    for (const friend of squad.members) {
      if (friend.steamId === selfSteamId) continue;
      const rival = squad.members.find(
        (member) =>
          member.steamId !== selfSteamId &&
          member.steamId !== friend.steamId &&
          sharesSkinFor(member, hero) &&
          memberRank(member, hero) > ownRank,
      );
      const known = friends.get(friend.steamId);
      if (known && (known.by !== null || !rival)) continue;
      friends.set(friend.steamId, {
        name: memberLabel(friend),
        by: rival ? memberLabel(rival) : null,
      });
    }
  }
  if (friends.size === 0) return { kind: "alone" };

  const seers: string[] = [];
  const outranked: OutrankedFriend[] = [];
  for (const { name, by } of friends.values()) {
    if (by === null) seers.push(name);
    else outranked.push({ name, by });
  }
  return { kind: "squad", seers, outranked };
};
