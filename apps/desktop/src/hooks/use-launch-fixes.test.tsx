import { beforeEach, describe, expect, it, mock } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as tauriCore from "@tauri-apps/api/core";
import { renderToStaticMarkup } from "react-dom/server";
import type { LaunchFixChoice } from "@/components/mod-health/launch-fix-dialog";
import { modHealthQueryKey } from "@/lib/mods/mod-health-queries";
import { placeholderModFromManifest } from "@/lib/store/utils/manifest-install-state";
import type { ModHealth } from "@/types/generated/ModHealth";
import type { ModHealthReport } from "@/types/generated/ModHealthReport";
import { ModStatus } from "@/types/mods";

const order: string[] = [];
const fixed: string[][] = [];
let chosen: string[] = [];
let cancelled = false;
let cancelWhileFixing = false;

mock.module("@tauri-apps/api/core", () => ({
  ...tauriCore,
  invoke: async (command: string, args: { modIds?: string[] }) => {
    if (command === "get_mod_compatibility_settings") {
      return Object.fromEntries(
        MOD_IDS.map((modId) => [modId, chosen.includes(modId)]),
      );
    }
    if (command !== "fix_mods") return null;
    order.push("fix");
    fixed.push(args.modIds ?? []);
    cancelled = cancelWhileFixing;
    return { status: "reviewRequired" };
  },
}));
mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));
mock.module("@/components/providers/compatibility-review", () => ({
  useCompatibilityReview: () => async () => {
    order.push("review");
    return true;
  },
  useLaunchFixPrompt:
    () =>
    async ({ count }: { count: number }): Promise<LaunchFixChoice> => {
      order.push(`ask about ${count}`);
      return "launch";
    },
}));
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: { success: () => {}, error: () => {} },
}));

const { useLaunchFixes } = await import("./use-launch-fixes");
const { usePersistedStore } = await import("@/lib/store");

const MOD_IDS = ["chosen", "new"];

const health = (modId: string): ModHealth => ({
  modId,
  status: "fixable",
  symptoms: ["cameraAim"],
  fixSymptoms: ["cameraAim"],
  remainingSymptoms: [],
  repairs: 1,
  warnings: 0,
  gameBuild: 6200,
  checkedAt: "2026-12-24T12:00:00Z",
  source: "standalone",
});

const prepare = () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData<ModHealthReport>(modHealthQueryKey(null), {
    gameBuild: 6200,
    previousGameBuild: 6200,
    mods: MOD_IDS.map(health),
  });
  const hooks: ReturnType<typeof useLaunchFixes>[] = [];
  const Probe = () => {
    hooks.push(useLaunchFixes());
    return null;
  };
  renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <Probe />
    </QueryClientProvider>,
  );
  const prepareModFixes = hooks[0];
  if (!prepareModFixes) throw new Error("useLaunchFixes did not render");
  return prepareModFixes(null, {
    beforeDialog: () => order.push("hide checklist"),
    beforeFix: () => order.push("show fixing"),
    isCancelled: () => cancelled,
  });
};

describe("useLaunchFixes", () => {
  beforeEach(() => {
    order.length = 0;
    fixed.length = 0;
    chosen = [];
    cancelled = false;
    cancelWhileFixing = false;
    usePersistedStore.setState({
      autoFixMods: false,
      localMods: MOD_IDS.map((remoteId) => ({
        ...placeholderModFromManifest(
          remoteId,
          {
            enabled: true,
            shard: 0,
            currentVpks: [],
            disabledVpks: [],
            originalVpkNames: [],
          },
          [],
        ),
        status: ModStatus.Installed,
      })),
    });
    for (const modId of MOD_IDS) {
      usePersistedStore.getState().setModEnabledInCurrentProfile(modId, true);
    }
  });

  it("asks nothing once the launch was cancelled", async () => {
    cancelled = true;

    expect(await prepare()).toBe(false);
    expect(order).toEqual([]);
  });

  it("still updates chosen mods when the player leaves the others unfixed", async () => {
    chosen = ["chosen"];

    expect(await prepare()).toBe(true);
    expect(order).toEqual([
      "hide checklist",
      "ask about 1",
      "show fixing",
      "fix",
      "hide checklist",
      "review",
    ]);
    expect(fixed).toEqual([["chosen"]]);
  });

  it("opens no review after the launch was cancelled while fixing", async () => {
    chosen = MOD_IDS;
    cancelWhileFixing = true;

    expect(await prepare()).toBe(false);
    expect(order).toEqual(["show fixing", "fix"]);
  });
});
