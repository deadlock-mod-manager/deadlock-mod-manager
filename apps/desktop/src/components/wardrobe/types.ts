import type { Squad } from "@deadlock-mods/shared";
import type { MainRoster } from "@/lib/squads/main-priorities";
import type { WardrobeSkin } from "@/lib/squads/wardrobe";

/** A friend who gets another member's skin on the hero, because that member ranks it higher. */
export type OutrankedFriend = { name: string; by: string };

/** Who sees the look the user wears on a hero. */
export type WardrobeAudience =
  | {
      kind: "private" | "notSharing" | "defaultLook" | "shared" | "alone";
    }
  | { kind: "squad"; seers: string[]; outranked: OutrankedFriend[] };

export type WardrobeAudienceInput = {
  hero: string;
  roster: MainRoster;
  shareSkins: boolean;
  /** False while the hero wears the default look. */
  wearsSkin: boolean;
  /** Undefined until the squads are known. */
  squads: readonly Squad[] | undefined;
  selfSteamId: string | null;
};

/** A hero's look: one of their skins, or null for the default look. */
export type WardrobeLook = { key: string; mod: WardrobeSkin | null };
