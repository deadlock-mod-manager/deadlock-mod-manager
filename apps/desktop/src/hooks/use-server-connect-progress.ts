import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import logger from "@/lib/logger";
import {
  dismissJoinToast,
  reportsCurrentJoin,
  showConnectStep,
  showJoined,
  showJoinStep,
} from "@/lib/server-join-toast";

type ConnectProgress = {
  status:
    | "waiting-for-game"
    | "waiting-for-client"
    | "retrying"
    | "connected"
    | "monitoring-stopped"
    | "timed-out"
    | "game-closed";
  address: string;
  attempt: number;
};

/**
 * Continues the join toast with what the Rust connect watchdog is doing. The
 * watchdog runs for minutes, so this is mounted for the whole app.
 */
export const useServerConnectProgress = () => {
  const { t } = useTranslation();

  useEffect(() => {
    const unlisten = listen<ConnectProgress>(
      "server-connect-progress",
      ({ payload: { status, address } }) => {
        // Every watch starts with one of these two.
        if (status === "waiting-for-game") {
          showJoinStep("starting", address, t);
          return;
        }
        if (status === "waiting-for-client") {
          showJoinStep("loading", address, t);
          return;
        }
        if (!reportsCurrentJoin()) return;
        switch (status) {
          case "retrying":
            showJoinStep("retrying", address, t);
            return;
          case "connected":
            showJoined(address, t);
            return;
          case "timed-out":
            showConnectStep({ address }, t);
            return;
          case "game-closed":
          case "monitoring-stopped":
            dismissJoinToast();
            return;
          default: {
            const exhaustive: never = status;
            logger
              .withMetadata({ status: exhaustive })
              .warn("Unhandled server connect status");
          }
        }
      },
    );

    return () => {
      unlisten.then((off) => off());
    };
  }, [t]);
};
