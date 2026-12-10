import { useState } from "react";
import { isSquadsHud } from "@/lib/constants";
import { isExperimentalFeatureOn } from "@/lib/features";
import { type State, usePersistedStore } from "@/lib/store";
import { useWardrobeDialog } from "@/lib/wardrobe-dialog";

/** Squads or next-match skins are on, or a session left work behind that only this runtime undoes. */
const squadsRuntimeNeeded = (state: State): boolean =>
  isExperimentalFeatureOn(state, "squads") ||
  state.hotSwapEnabled ||
  state.friendSkinRecords.length > 0 ||
  state.ownSkinPicks.length > 0 ||
  state.localMods.some(isSquadsHud) ||
  Object.values(state.profiles).some((profile) =>
    profile.mods.some(isSquadsHud),
  );

const alwaysNeeded = () => true;

/**
 * Whether the background work behind squad skins and Wardrobe picks runs.
 * Once needed it stays on for the session, so turning the switches off still
 * lets it undo friends' skins, take the icon HUD out and clear the shared
 * loadout. An open Wardrobe needs it too: its picks go on through the cycle
 * this work registers, which must be there before the first pick.
 */
export const useSquadsRuntimeActive = (): boolean => {
  const [latched, setLatched] = useState(false);
  const wardrobeOpen = useWardrobeDialog((s) => s.open);
  const persistedNeed = usePersistedStore(
    latched ? alwaysNeeded : squadsRuntimeNeeded,
  );
  const needed = wardrobeOpen || persistedNeed;
  if (needed && !latched) setLatched(true);
  return needed;
};
