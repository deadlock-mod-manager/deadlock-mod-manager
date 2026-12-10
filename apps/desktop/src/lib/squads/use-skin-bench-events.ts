import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";
import type { SkinBench } from "@/types/generated/SkinBench";
import { requestReception } from "./reception";
import { loadSkinBench, useSkinBench } from "./skin-bench";

const SKIN_BENCH_EVENT = "skin-bench-updated";

/** Puts each build the bench copies into the next map as soon as it is copied. */
export const useSkinBenchEvents = () => {
  useEffect(() => {
    void loadSkinBench();
    const unlisten = listen<SkinBench>(SKIN_BENCH_EVENT, (event) => {
      // A copy reported as the bench stops must not bring it back.
      if (useSkinBench.getState().bench === null) return;
      if (event.payload.error !== null) {
        useSkinBench.setState({ bench: event.payload });
        return;
      }
      // The sandbox line tells of the previous build until this one is in.
      useSkinBench.setState({ bench: event.payload, sandbox: null });
      void requestReception("change");
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, []);
};
