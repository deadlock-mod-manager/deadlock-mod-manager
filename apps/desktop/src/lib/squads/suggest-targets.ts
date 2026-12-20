import {
  MAX_SQUAD_PICKS,
  pickRemoteIdSchema,
  type Squad,
} from "@deadlock-mods/shared";

type SuggestBlock = "alreadySuggested" | "full";

export type SuggestTarget = { squad: Squad; blocked: SuggestBlock | null };

export type SuggestableMod = { remoteId: string; downloadable: boolean };

const blockFor = (squad: Squad, remoteId: string): SuggestBlock | null => {
  const picks = squad.picks ?? [];
  if (picks.some((pick) => pick.remoteId === remoteId)) {
    return "alreadySuggested";
  }
  return picks.length >= MAX_SQUAD_PICKS ? "full" : null;
};

/** Squads the mod can be suggested to; null hides the action. Servers without picks send no `picks`. */
export const suggestTargets = ({
  signedIn,
  squads,
  mod,
}: {
  signedIn: boolean;
  squads: readonly Squad[] | undefined;
  mod: SuggestableMod;
}): SuggestTarget[] | null => {
  if (
    !signedIn ||
    !mod.downloadable ||
    !pickRemoteIdSchema.safeParse(mod.remoteId).success
  ) {
    return null;
  }
  const targets = (squads ?? [])
    .filter((squad) => squad.picks !== undefined)
    .map((squad) => ({ squad, blocked: blockFor(squad, mod.remoteId) }));
  return targets.length > 0 ? targets : null;
};
