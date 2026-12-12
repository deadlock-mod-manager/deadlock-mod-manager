import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef } from "react";
import logger from "@/lib/logger";
import type { BuilderSite } from "@/types/generated/BuilderSite";
import { useBuilderPrompt } from "./use-forge-bridge";

export const useForgeLaunchPrompt = () => {
  const prompt = useBuilderPrompt();
  const promptRef = useRef(prompt);
  promptRef.current = prompt;

  useEffect(() => {
    let disposed = false;
    let pending = Promise.resolve();
    const drain = () => {
      pending = pending
        .then(async () => {
          if (disposed) return;
          const sites = await invoke<BuilderSite[]>("take_builder_launches");
          for (const site of sites) await promptRef.current(site, false);
        })
        .catch((error) => {
          logger.withError(error).error("Failed to handle builder launch");
        });
    };
    const unlisten = listen("forge-launch-requested", drain);
    unlisten.then(drain, (error) => {
      logger.withError(error).error("Failed to listen for builder launches");
      drain();
    });
    return () => {
      disposed = true;
      unlisten.then((dispose) => dispose()).catch(() => undefined);
    };
  }, []);
};
