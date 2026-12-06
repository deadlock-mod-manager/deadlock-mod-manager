import type { State } from "@/lib/store";
import type { ProfileId } from "@/types/profiles";

/**
 * The one gate before reception touches a profile: planning, a file change,
 * a download or a removal. Never during a bisect or a profile switch, only in
 * the profile it planned for, and never while a launch holds reception.
 */
export const mayTouchProfile = (
  state: Pick<State, "activeProfileId" | "isSwitching" | "bisectSession">,
  profileId: ProfileId,
  launchHolds: boolean,
): boolean =>
  !launchHolds &&
  state.activeProfileId === profileId &&
  !state.isSwitching &&
  state.bisectSession === null;
