import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";
import type { SkinBench } from "@/types/generated/SkinBench";
import { requestReception } from "./reception";
import { loadSkinBench, recordBuild, useSkinBench } from "./skin-bench";

const SKIN_BENCH_EVENT = "skin-bench-updated";

export const useRestoreSkinBench = () => {
  useEffect(() => {
    void loadSkinBench().then((restored) => {
      if (restored) void requestReception("change");
    });
  }, []);
};

/** Puts each build the bench copies into the next map as soon as it is copied. */
export const useSkinBenchEvents = () => {
  useRestoreSkinBench();
  useEffect(() => {
    const unlisten = listen<SkinBench>(SKIN_BENCH_EVENT, (event) => {
      // A copy reported as the bench stops must not bring it back.
      if (useSkinBench.getState().bench?.source !== event.payload.source)
        return;
      recordBuild(event.payload);
      if (event.payload.error !== null) return;
      void requestReception("change");
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, []);
};
