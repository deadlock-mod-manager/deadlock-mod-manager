import type { Squad } from "@deadlock-mods/shared";
import { hashKey, useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { useUnattendedModSwap } from "@/hooks/use-unattended-mod-swap";
import { queryClient } from "@/lib/client";
import { downloadManager } from "@/lib/download/manager";
import { didGameExit } from "@/lib/gameinfo-auto-reset";
import { STALE_TIME_POLL } from "@/lib/query-constants";
import {
  activeSyncServerUrl,
  nextMatchSkinsOn,
} from "@/lib/squads/active-sync-server";
import { watchFriendLoadouts } from "@/lib/squads/friend-loadouts";
import { setModPageOpener } from "@/lib/squads/file-choice-store";
import { setProposalToastRenderer } from "@/lib/squads/proposals";
import {
  isReceptionRunning,
  requestReception,
  setReceptionCycle,
} from "@/lib/squads/reception";
import { receptionCycle } from "@/lib/squads/reception-cycle";
import {
  holdSquadDownloads,
  releaseSquadDownloads,
} from "@/lib/squads/squad-downloads";
import { useMatchmakingGuard } from "@/lib/squads/use-matchmaking-guard";
import { squadsKey } from "@/lib/squads/use-squads";
import { type State, usePersistedStore } from "@/lib/store";
import { subscribeSyncLoginResults } from "@/lib/sync/use-sync-auth";
import { isGameRunning } from "@/lib/tauri-commands";
import { ModStatus } from "@/types/mods";
import { MissingSkinsPrompt } from "./missing-skins-prompt";
import { SquadOfferToast } from "./squad-reception-offer-toast";

const POLL_INTERVAL_MS = 60_000;
const CHANGE_DEBOUNCE_MS = 2000;

const RECEPTION_INPUTS = [
  "localMods",
  "profiles",
  "activeProfileId",
  "friendSkinRecords",
  "syncServerUrl",
  "experimentalFeatures",
  "memberReception",
  "receptionDefault",
  "askOnlySquads",
  "onlyWhenOnline",
  "nsfwSettings",
  "allowNsfwFromSquads",
  "downloadInBackground",
  "hotSwapEnabled",
  "hotSwapMatchmakingGuard",
  "squadsIconHud",
  "ownSkinPicks",
  "keepOwnSkinHeroes",
] as const satisfies readonly (keyof State)[];

/**
 * Runs squad skin reception once at startup, every minute, after a sign-in,
 * after the library or the sharing settings change, when a friend publishes,
 * changes or withdraws skins, and when the game closes.
 * Hosts the launch prompt for friends' skins that are not downloaded yet.
 * Mounted inside the dialog providers the install path needs.
 */
export const SquadReceptionRenderer = () => {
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

  const navigate = useNavigate();

  useEffect(() => {
    latestSwap.current = swap;
  });

  useEffect(() => {
    setModPageOpener((remoteId) => navigate(`/mods/${remoteId}`));
  }, [navigate]);

  useEffect(() => {
    setProposalToastRenderer((proposal) => (
      <SquadOfferToast proposal={proposal} />
    ));
    return () => setProposalToastRenderer(null);
  }, []);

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
    const unsubscribeLogin = subscribeSyncLoginResults((result) => {
      if (result.outcome === "completed") void requestReception("signIn");
    });
    const unsubscribeStore = usePersistedStore.subscribe((state, previous) => {
      // A cycle's own swaps would otherwise schedule the next cycle.
      if (isReceptionRunning()) return;
      if (RECEPTION_INPUTS.some((key) => state[key] !== previous[key])) {
        receiveSoon();
      }
    });
    // Any squads poll can bring a friend's new loadout, the bottom bar's included.
    const seeLoadouts = watchFriendLoadouts(receiveSoon);
    const unsubscribeSquads = queryClient.getQueryCache().subscribe((event) => {
      const origin = activeSyncServerUrl(usePersistedStore.getState());
      if (
        origin === null ||
        event.type !== "updated" ||
        event.action.type !== "success" ||
        event.query.queryHash !== hashKey(squadsKey(origin))
      ) {
        return;
      }
      const squads = queryClient.getQueryData<Squad[]>(squadsKey(origin));
      if (squads) seeLoadouts(squads);
    });

    return () => {
      setReceptionCycle(null);
      clearTimeout(debounce);
      clearInterval(poll);
      unsubscribeLogin();
      unsubscribeStore();
      unsubscribeSquads();
    };
  }, []);

  useEffect(() => {
    const previous = wasRunning.current;
    wasRunning.current = gameRunning;
    const state = usePersistedStore.getState();
    // The next-match option shows friends' skins from those copies mid-game.
    if (previous !== true && gameRunning === true && !nextMatchSkinsOn(state)) {
      void holdSquadDownloads(state.localMods, (remoteId) =>
        downloadManager.pauseDownload(remoteId),
      );
    }
    if (didGameExit(previous, gameRunning)) {
      void releaseSquadDownloads(
        (remoteId) => downloadManager.resumeDownload(remoteId),
        (remoteId) => {
          const store = usePersistedStore.getState();
          const mod = store.localMods.find((m) => m.remoteId === remoteId);
          if (mod?.status === ModStatus.Paused) {
            store.setModStatus(remoteId, ModStatus.FailedToDownload);
          }
        },
      );
      void requestReception("gameClosed");
    }
  }, [gameRunning]);

  return <MissingSkinsPrompt />;
};
