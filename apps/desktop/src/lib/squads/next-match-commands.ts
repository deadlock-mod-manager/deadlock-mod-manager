import { invoke } from "@tauri-apps/api/core";
import logger from "@/lib/logger";
import type { LiveMatchStatus } from "@/types/generated/LiveMatchStatus";
import type { MatchmakingState } from "@/types/generated/MatchmakingState";
import type { SquadsLaunchOnly } from "@/types/generated/SquadsLaunchOnly";
import type { SquadsOverlayMap } from "@/types/generated/SquadsOverlayMap";
import type { SquadsOverlayOutcome } from "@/types/generated/SquadsOverlayOutcome";
import type { SquadsOverlaySkin } from "@/types/generated/SquadsOverlaySkin";
import type { SquadsOverlayStatus } from "@/types/generated/SquadsOverlayStatus";
import type { SquadsSwappableSkin } from "@/types/generated/SquadsSwappableSkin";

const applyOverlay =
  (map: SquadsOverlayMap) =>
  (skins: SquadsOverlaySkin[], hidden: string[], nativeCards: boolean) =>
    skins.length === 0 && hidden.length === 0
      ? invoke<SquadsOverlayOutcome>("remove_squads_overlays")
      : invoke<SquadsOverlayOutcome>("apply_squads_overlay", {
          map,
          skins,
          hidden,
          nativeCards,
        });

/**
 * Skins the running game shows from its next match, and mounted skins whose
 * files the game's own hide. Two empty lists remove them. `nativeCards` also
 * replaces the hero cards the game itself loads.
 */
export const applySquadsOverlay = applyOverlay("start");

/**
 * The same skins in the hideout's map. The game holds it while the player is
 * in the hideout, so it usually goes in during the next match.
 */
export const applyHideoutOverlay = applyOverlay("dlHideout");

/**
 * The same skins in the sandbox's map, for the skin test bench. The game holds
 * it while the player is in the sandbox, so it goes in back in the hideout.
 */
export const applySandboxOverlay = applyOverlay("newPlayerBasics");

/** Where each skin's files are in the profile the running game mounted; null when it mounted none. */
export const getSquadsSwappableSkins = (skins: SquadsOverlaySkin[]) =>
  invoke<SquadsSwappableSkin[] | null>("get_squads_swappable_skins", {
    skins,
  });

/**
 * What showing `skins` and hiding `hidden` leaves until the game restarts;
 * null when the game mounted no profile or a skin is not on disk.
 */
export const getSquadsLaunchOnly = (
  skins: SquadsOverlaySkin[],
  hidden: string[],
  nativeCards: boolean,
) =>
  invoke<SquadsLaunchOnly | null>("get_squads_launch_only", {
    skins,
    hidden,
    nativeCards,
  });

/** Which overlays exist, and which of them the running game has loaded. */
export const getSquadsOverlayStatus = () =>
  invoke<SquadsOverlayStatus>("get_squads_overlay_status");

/** Whether matchmaking may be under way, read fresh from the game's console log. */
export const getMatchmakingGuard = async (): Promise<MatchmakingState> =>
  (await invoke<LiveMatchStatus>("get_live_match")).matchmaking;

/** Turns the backend's guard on while hot swap and its matchmaking pause are both on. */
export const setMatchmakingGuard = (enabled: boolean) =>
  invoke<void>("set_matchmaking_guard", { enabled });

let removals = 0;

/** How many removals have started, so an apply can tell one ran while it worked. */
export const removalCount = (): number => removals;

/** Removes the next-match skins from every profile. Null when that failed, which is logged. */
export const removeSquadsOverlays =
  async (): Promise<SquadsOverlayOutcome | null> => {
    removals++;
    try {
      return await invoke<SquadsOverlayOutcome>("remove_squads_overlays");
    } catch (error) {
      logger.withError(error).warn("Could not remove the next-match skins");
      return null;
    }
  };
