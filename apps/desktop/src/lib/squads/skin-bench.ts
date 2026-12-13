import { normalizeHero } from "@deadlock-mods/shared";
import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { createLogger } from "@/lib/logger";
import type { SkinBench } from "@/types/generated/SkinBench";
import type { SquadsOverlayOutcome } from "@/types/generated/SquadsOverlayOutcome";
import type { SquadsOverlayRefusal } from "@/types/generated/SquadsOverlayRefusal";

/** The id of the bench's copy, Rust's `BENCH_MOD_ID`: the same for every bench. */
export const SKIN_BENCH_ID = "skin-bench";

/** What the latest copy into the sandbox's map left. */
type SandboxCopy =
  | { kind: "ready" }
  /** The player is in the sandbox: it goes in once they leave. */
  | { kind: "waiting" }
  | { kind: "refused"; reason: SquadsOverlayRefusal["kind"] }
  | { kind: "failed" };

/** The skin test bench Rust follows, null while none runs, and its sandbox copy. */
export const useSkinBench = create<{
  bench: SkinBench | null;
  sandbox: SandboxCopy | null;
}>()(() => ({ bench: null, sandbox: null }));

/** The sandbox copy an apply left; null when it threw. */
export const sandboxCopy = (
  outcome: SquadsOverlayOutcome | null,
): SandboxCopy => {
  if (outcome === null) return { kind: "failed" };
  if (outcome.status === "deferred") return { kind: "waiting" };
  if (outcome.status === "refused") {
    return { kind: "refused", reason: outcome.reason.kind };
  }
  return { kind: "ready" };
};

/** The bench's build as an own pick for its hero, which it wears over the user's pick. */
export const benchPick = (): { heroKey: string; remoteId: string } | null => {
  const { bench } = useSkinBench.getState();
  const heroKey = normalizeHero(bench?.hero);
  return bench && heroKey ? { heroKey, remoteId: SKIN_BENCH_ID } : null;
};

/** Whether `remoteId` names the bench's copy, which only the mod library holds. */
export const isBenchSkin = (remoteId: string): boolean =>
  remoteId === SKIN_BENCH_ID && useSkinBench.getState().bench !== null;

/** The name of the file the bench follows. */
export const benchFileName = (bench: SkinBench): string =>
  bench.source.split(/[/\\]/).pop() ?? bench.source;

/** Copies the VPK at `path` for the next map, and again after each rebuild. */
export const startSkinBench = (path: string) =>
  invoke<SkinBench>("start_skin_bench", { path });

/** Stops following the VPK and deletes the bench's copy. */
export const stopSkinBench = () => invoke<void>("stop_skin_bench");

const logger = createLogger("skin-bench");

/** Puts the bench Rust follows, which outlives a webview reload, in the store unless one is there. */
export const loadSkinBench = async () => {
  try {
    const bench = await invoke<SkinBench | null>("get_skin_bench");
    if (useSkinBench.getState().bench === null)
      useSkinBench.setState({ bench });
  } catch (error) {
    logger.withError(error).warn("Could not read the skin test bench");
  }
};
