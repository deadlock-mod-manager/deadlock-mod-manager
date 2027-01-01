import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef } from "react";
import { useLaunch } from "@/hooks/use-launch";
import { libraryReady } from "@/lib/library-ready";
import { createLogger } from "@/lib/logger";
import {
  runSilentLaunch,
  SILENT_LAUNCH_REQUESTED_EVENT,
  takeSilentLaunch,
} from "@/lib/silent-launch";

const logger = createLogger("silent-launch");

export const useSilentLaunch = () => {
  const { launch } = useLaunch();
  const launchRef = useRef(launch);
  launchRef.current = launch;

  useEffect(() => {
    let disposed = false;
    const drain = async () => {
      try {
        if (disposed || !(await takeSilentLaunch())) return;
        await libraryReady;
        await runSilentLaunch(() => launchRef.current());
      } catch (error) {
        logger.withError(error).error("Failed to handle a launch from Steam");
      }
    };
    const unlisten = listen(SILENT_LAUNCH_REQUESTED_EVENT, drain);
    unlisten.then(drain, (error) => {
      logger.withError(error).error("Failed to listen for Steam launches");
      void drain();
    });
    return () => {
      disposed = true;
      unlisten.then((dispose) => dispose()).catch(() => undefined);
    };
  }, []);
};
