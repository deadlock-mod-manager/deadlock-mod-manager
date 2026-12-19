import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useUnattendedModSwap } from "@/hooks/use-unattended-mod-swap";
import { didGameExit } from "@/lib/gameinfo-auto-reset";
import { STALE_TIME_POLL } from "@/lib/query-constants";
import { activeSyncServerUrl } from "@/lib/squads/active-sync-server";
import {
  isReceptionRunning,
  requestReception,
  setReceptionCycle,
  resetSkinSession,
} from "@/lib/squads/reception";
import { receptionCycle } from "@/lib/squads/reception-cycle";
import { clearChosenTrees } from "@/lib/squads/squad-skin-tree";
import { useMatchmakingGuard } from "@/lib/squads/use-matchmaking-guard";
import { useSkinBenchEvents } from "@/lib/squads/use-skin-bench-events";
import { type State, usePersistedStore } from "@/lib/store";
import { isGameRunning } from "@/lib/tauri-commands";

const POLL_INTERVAL_MS = 60_000;
const CHANGE_DEBOUNCE_MS = 2000;

/** Only the user changes these; no cycle writes them. */
const RECEPTION_SETTINGS = [
  "memberReception",
  "receptionDefault",
  "askOnlySquads",
  "onlyWhenOnline",
  "nsfwSettings",
  "allowNsfwFromSquads",
  "downloadInBackground",
  "squadsNativeCards",
  "keepOwnSkinHeroes",
  "hotSwapEnabled",
  "hotSwapMatchmakingGuard",
  "squadsIconHud",
] as const satisfies readonly (keyof State)[];

const RECEPTION_INPUTS = [
  "localMods",
  "profiles",
  "activeProfileId",
  "friendSkinRecords",
  "syncServerUrl",
  "experimentalFeatures",
  "ownSkinPicks",
  ...RECEPTION_SETTINGS,
] as const satisfies readonly (keyof State)[];

export const SkinRuntime = () => {
  const swap = useUnattendedModSwap({ refuseIfGameRunning: true });
  const latestSwap = useRef(swap);
  const gamePath = usePersistedStore((state) => state.gamePath);
  const wasRunning = useRef<boolean | undefined>(undefined);
  const { data: gameRunning } = useQuery({
    queryKey: ["is-game-running"],
    queryFn: isGameRunning,
    staleTime: STALE_TIME_POLL,
    enabled: !!gamePath,
  });

  useMatchmakingGuard(gameRunning === true);
  useSkinBenchEvents();

  useEffect(() => {
    latestSwap.current = swap;
  });

  useEffect(() => {
    setReceptionCycle((trigger, signal) =>
      receptionCycle(trigger, signal, latestSwap.current),
    );
    void requestReception("startup");

    let debounce: ReturnType<typeof setTimeout> | undefined;
    const receiveSoon = () => {
      clearTimeout(debounce);
      debounce = setTimeout(
        () => void requestReception("change"),
        CHANGE_DEBOUNCE_MS,
      );
    };
    const poll = setInterval(
      () => void requestReception("poll"),
      POLL_INTERVAL_MS,
    );
    const unsubscribeStore = usePersistedStore.subscribe((state, previous) => {
      const changed = (keys: readonly (keyof State)[]) =>
        keys.some((key) => state[key] !== previous[key]);
      const profileChanged = state.activeProfileId !== previous.activeProfileId;
      if (profileChanged) clearChosenTrees();
      if (
        profileChanged ||
        activeSyncServerUrl(state) !== activeSyncServerUrl(previous)
      ) {
        void resetSkinSession();
        return;
      }
      if (previous.isSwitching && !state.isSwitching) {
        void requestReception("change");
        return;
      }
      // A cycle's own swaps would otherwise schedule the next cycle.
      if (isReceptionRunning() && !changed(RECEPTION_SETTINGS)) return;
      if (changed(RECEPTION_INPUTS)) receiveSoon();
    });

    return () => {
      setReceptionCycle(null);
      clearTimeout(debounce);
      clearInterval(poll);
      unsubscribeStore();
    };
  }, []);

  useEffect(() => {
    const previous = wasRunning.current;
    wasRunning.current = gameRunning;
    if (didGameExit(previous, gameRunning)) void requestReception("gameClosed");
  }, [gameRunning]);

  return null;
};
