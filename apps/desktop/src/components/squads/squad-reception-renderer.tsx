import type { Squad } from "@deadlock-mods/shared";
import { hashKey, useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { queryClient } from "@/lib/client";
import { downloadManager } from "@/lib/download/manager";
import { didGameExit } from "@/lib/gameinfo-auto-reset";
import { STALE_TIME_POLL } from "@/lib/query-constants";
import {
  activeSyncServerUrl,
  nextMatchFriendSkinsOn,
} from "@/lib/squads/active-sync-server";
import { setModPageOpener } from "@/lib/squads/file-choice-store";
import { setProposalToastRenderer } from "@/lib/squads/proposals";
import { receptionSignature } from "@/lib/squads/reception-input";
import { requestReception, resetSkinSession } from "@/lib/squads/reception";
import {
  holdSquadDownloads,
  releaseSquadDownloads,
} from "@/lib/squads/squad-downloads";
import { squadsKey } from "@/lib/squads/use-squads";
import { usePersistedStore } from "@/lib/store";
import { subscribeSyncLoginResults } from "@/lib/sync/use-sync-auth";
import { isGameRunning } from "@/lib/tauri-commands";
import { ModStatus } from "@/types/mods";
import { MissingSkinsPrompt } from "./missing-skins-prompt";
import { SquadOfferToast } from "./squad-reception-offer-toast";

const CHANGE_DEBOUNCE_MS = 2000;

export const SquadReceptionRenderer = () => {
  const gamePath = usePersistedStore((state) => state.gamePath);
  const wasRunning = useRef<boolean | undefined>(undefined);
  const { data: gameRunning } = useQuery({
    queryKey: ["is-game-running"],
    queryFn: isGameRunning,
    staleTime: STALE_TIME_POLL,
    enabled: !!gamePath,
  });

  const navigate = useNavigate();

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
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const receiveSoon = () => {
      clearTimeout(debounce);
      debounce = setTimeout(
        () => void requestReception("change"),
        CHANGE_DEBOUNCE_MS,
      );
    };
    const unsubscribeLogin = subscribeSyncLoginResults((result) => {
      if (
        result.outcome === "completed" &&
        result.server === activeSyncServerUrl(usePersistedStore.getState())
      ) {
        void resetSkinSession();
      }
    });
    // Any squads poll can bring a friend's new loadout or presence, the bottom bar's included.
    let seen: string | null = null;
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
      if (!squads) return;
      const signature = receptionSignature(squads, Date.now());
      if (seen !== null && signature !== seen) receiveSoon();
      seen = signature;
    });

    return () => {
      clearTimeout(debounce);
      unsubscribeLogin();
      unsubscribeSquads();
    };
  }, []);

  useEffect(() => {
    const previous = wasRunning.current;
    wasRunning.current = gameRunning;
    const state = usePersistedStore.getState();
    // The next-match option shows friends' skins from those copies mid-game.
    if (
      previous !== true &&
      gameRunning === true &&
      !nextMatchFriendSkinsOn(state)
    ) {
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
    }
  }, [gameRunning]);

  return <MissingSkinsPrompt />;
};
