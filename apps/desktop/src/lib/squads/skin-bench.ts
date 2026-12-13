import { normalizeHero } from "@deadlock-mods/shared";
import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";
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

const HISTORY_KEY = "live-test-history";
const timestamp = z.int().nonnegative().max(8_640_000_000_000_000);
const buildHistory = z.object({
  lastCopiedAt: timestamp.nullable(),
  history: z
    .array(
      z.object({
        id: z.uuid().default(() => crypto.randomUUID()),
        revision: z.int().positive(),
        time: timestamp,
        error: z.boolean(),
      }),
    )
    .max(5),
});

type BuildHistory = z.infer<typeof buildHistory>;

const emptyHistory: BuildHistory = { lastCopiedAt: null, history: [] };

// Rust keeps watching across webview reloads. Only reuse times observed for the same build.
const restoredHistory = (bench: SkinBench): BuildHistory => {
  try {
    const saved = sessionStorage.getItem(HISTORY_KEY);
    if (!saved) return emptyHistory;
    const parsed = buildHistory.safeParse(JSON.parse(saved));
    if (parsed.success && parsed.data.history[0]?.revision === bench.revision) {
      return parsed.data;
    }
  } catch {
    // The test can still run when session storage is unavailable.
  }
  return emptyHistory;
};

export const useSkinBench = create<
  BuildHistory & {
    bench: SkinBench | null;
    sandbox: SandboxCopy | null;
  }
>()(() => ({ bench: null, sandbox: null, ...emptyHistory }));

export const recordBuild = (bench: SkinBench) => {
  const time = Date.now();
  const current = useSkinBench.getState();
  const previous =
    current.bench?.source === bench.source ? current : emptyHistory;
  const recent = {
    lastCopiedAt: bench.error ? previous.lastCopiedAt : time,
    history: [
      {
        id: crypto.randomUUID(),
        revision: bench.revision,
        error: !!bench.error,
        time,
      },
      ...previous.history,
    ].slice(0, 5),
  };
  useSkinBench.setState({
    bench,
    ...recent,
    sandbox: bench.error ? current.sandbox : null,
  });
  saveHistory(recent);
};

const saveHistory = (recent: BuildHistory | null) => {
  try {
    if (recent) sessionStorage.setItem(HISTORY_KEY, JSON.stringify(recent));
    else sessionStorage.removeItem(HISTORY_KEY);
  } catch {
    // Keep in-memory history if the webview cannot save it.
  }
};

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
export const stopSkinBench = async () => {
  await invoke<void>("stop_skin_bench");
  useSkinBench.setState({ bench: null, sandbox: null, ...emptyHistory });
  saveHistory(null);
};

const logger = createLogger("skin-bench");

/** Puts the bench Rust follows, which outlives a webview reload, in the store unless one is there. */
export const loadSkinBench = async () => {
  const initial = useSkinBench.getState();
  if (initial.bench) return;
  try {
    const bench = await invoke<SkinBench | null>("get_skin_bench");
    if (bench && useSkinBench.getState() === initial) {
      useSkinBench.setState({ bench, ...restoredHistory(bench) });
      return true;
    }
  } catch (error) {
    logger.withError(error).warn("Could not read the skin test bench");
  }
};
