import { launchHoldsReception, useLaunchProgress } from "@/lib/launch-progress";
import { usePersistedStore } from "@/lib/store";
import { isGameRunning } from "@/lib/tauri-commands";
import type { ProfileId } from "@/types/profiles";
import { nextMatchFriendSkinsOn } from "./active-sync-server";
import { mayTouchProfile } from "./profile-gate";
import type { ReceptionTrigger } from "./reception";

/** What one reception cycle may do, decided once from its trigger and the game's state when it starts. */
export type CyclePolicy = {
  trigger: ReceptionTrigger;
  /**
   * The cycle right before the game starts: it may change files while the
   * launch holds every other cycle, asks nothing and downloads nothing.
   */
  launching: boolean;
  /** Read once; every file change still checks the game afresh. */
  gameRunning: boolean;
  /** Offers are listed and announced. */
  asks: boolean;
  /** Squad downloads may start: while the game runs, only when the next match can show them. */
  downloads: boolean;
  /** Squad downloads no friend offers any more may be removed. */
  removesUnused: boolean;
  /** The cycle puts the next match's skins in or takes them out when it ends. */
  updatesNextMatch: boolean;
};

export const cyclePolicy = async (
  trigger: ReceptionTrigger,
): Promise<CyclePolicy> => {
  const launching = trigger === "launch";
  const gameRunning = await isGameRunning().catch(() => true);
  return {
    trigger,
    launching,
    gameRunning,
    asks: !launching,
    downloads:
      !launching &&
      (!gameRunning || nextMatchFriendSkinsOn(usePersistedStore.getState())),
    removesUnused: !launching && !gameRunning,
    updatesNextMatch: !launching,
  };
};

/** `mayTouchProfile` on the current state; only the launch's own cycle passes the launch's hold. */
export const mayTouchNow = (
  policy: Pick<CyclePolicy, "launching">,
  profileId: ProfileId,
): boolean =>
  mayTouchProfile(
    usePersistedStore.getState(),
    profileId,
    !policy.launching && launchHoldsReception(useLaunchProgress.getState()),
  );
