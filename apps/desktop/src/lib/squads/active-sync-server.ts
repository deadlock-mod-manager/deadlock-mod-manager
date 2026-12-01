import { isExperimentalFeatureOn } from "@/lib/features";
import type { State } from "@/lib/store";

/** The saved sync server while the experimental Squads switch is on; null otherwise, so nothing is sent. */
export const activeSyncServerUrl = (
  state: Pick<State, "syncServerUrl" | "experimentalFeatures">,
): string | null =>
  isExperimentalFeatureOn(state, "squads") ? state.syncServerUrl : null;
