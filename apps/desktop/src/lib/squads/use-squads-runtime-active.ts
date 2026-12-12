import { useState } from "react";
import { isSquadsHud } from "@/lib/constants";
import { isExperimentalFeatureOn } from "@/lib/features";
import { type State, usePersistedStore } from "@/lib/store";

/** Squads is on, or a session with it on left work behind that only Squads undoes. */
const squadsRuntimeNeeded = (state: State): boolean =>
  isExperimentalFeatureOn(state, "squads") ||
  state.friendSkinRecords.length > 0 ||
  state.ownSkinPicks.length > 0 ||
  state.localMods.some(isSquadsHud) ||
  Object.values(state.profiles).some((profile) =>
    profile.mods.some(isSquadsHud),
  );

const alwaysNeeded = () => true;

/**
 * Whether Squads' background work runs. Once needed it stays on for the
 * session, so turning Squads off still lets it undo friends' skins, take the
 * icon HUD out and clear the shared loadout.
 */
export const useSquadsRuntimeActive = (): boolean => {
  const [latched, setLatched] = useState(false);
  const needed = usePersistedStore(
    latched ? alwaysNeeded : squadsRuntimeNeeded,
  );
  if (needed && !latched) setLatched(true);
  return needed;
};
