import { joinSquadInputSchema } from "@deadlock-mods/shared";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { isExperimentalFeatureOn } from "@/lib/features";
import { createLogger } from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import { parseSyncServerUrl } from "@/lib/sync/server-url";
import { takePendingSyncJoin } from "@/lib/sync/sync-client";
import { SYNC_JOIN_REQUESTED_EVENT } from "@/lib/sync/sync-schemas";
import { setPendingJoin } from "./pending-join";

const logger = createLogger("squads");

/** Opens the Squads page for an invite link; the page asks before the link's server is contacted. */
export const useSyncJoinLinks = () => {
  // useNavigate changes identity on every route change; a ref keeps the listener registered once.
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  useEffect(() => {
    const take = async () => {
      try {
        const link = await takePendingSyncJoin();
        if (link === null) return;
        if (!isExperimentalFeatureOn(usePersistedStore.getState(), "squads")) {
          logger.info("Ignored a squad invite link while Squads is off");
          return;
        }
        const origin = parseSyncServerUrl(link.server);
        if (
          origin === null ||
          !joinSquadInputSchema.safeParse({ code: link.code }).success
        ) {
          logger.warn("Ignored an invalid squad invite link");
          return;
        }
        setPendingJoin({ origin, code: link.code, confirmed: false });
        navigateRef.current("/squads");
      } catch (error) {
        logger.withError(error).warn("Could not read the squad invite link");
      }
    };

    const unlisten = listen(SYNC_JOIN_REQUESTED_EVENT, () => void take());
    // Rust holds the link, so one that started the app is read here.
    unlisten.then(
      () => take(),
      (error) => {
        logger.withError(error).warn("Could not listen for squad invites");
        void take();
      },
    );
    return () => {
      unlisten.then((dispose) => dispose()).catch(() => undefined);
    };
  }, []);
};
