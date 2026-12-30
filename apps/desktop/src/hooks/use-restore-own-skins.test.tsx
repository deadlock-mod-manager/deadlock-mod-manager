import { beforeEach, describe, expect, it, mock } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { restoreOwnSkins as RestoreOwnSkins } from "@/lib/mods/own-skins";
import type { OwnSkinsResult } from "@/lib/mods/own-skins.types";

const warnings: string[] = [];
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: { warning: (title: string) => warnings.push(title) },
}));
mock.module("@/lib/analytics", () => ({ analytics: {} }));
mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));
mock.module("@/hooks/use-unattended-mod-swap", () => ({
  useUnattendedModSwap: () => ({}),
}));
mock.module("@/lib/mods/read-swap-profile", () => ({
  readSwapProfile: async () => ({ id: "default", folder: null }),
}));
mock.module("@/lib/mods/sync-installed-vpks", () => ({
  syncInstalledVpksFromManifest: async () => undefined,
}));
let gameRunning = false;
const actualTauri = await import("@/lib/tauri-commands");
mock.module("@/lib/tauri-commands", () => ({
  ...actualTauri,
  isGameRunning: async () => gameRunning,
}));

const HEROES = ["Abrams", "Haze", "Ivy"];
const tried: string[] = [];
let restoreHero: (hero: string) => OwnSkinsResult = () => "restored";
mock.module("@/lib/mods/own-skins", () => ({
  heroesToRestore: () => HEROES,
  restoreOwnSkins: async (
    ...[, , hero]: Parameters<typeof RestoreOwnSkins>
  ) => {
    tried.push(hero);
    return restoreHero(hero);
  },
}));

const { useRestoreOwnSkins } = await import("./use-restore-own-skins");
const { useLaunchProgress } = await import("@/lib/launch-progress");
const { useOwnSkinsProgress } = await import("@/lib/mods/own-skins-progress");
const { requestReception, setReceptionCycle } =
  await import("@/lib/squads/reception");

const restoreAll = () => {
  const hooks: (() => Promise<void>)[] = [];
  const Probe = () => {
    hooks.push(useRestoreOwnSkins());
    return null;
  };
  renderToStaticMarkup(<Probe />);
  return hooks[0]?.();
};

describe("restoring own skins on several heroes", () => {
  beforeEach(() => {
    tried.length = 0;
    warnings.length = 0;
    gameRunning = false;
    restoreHero = () => "restored";
    useLaunchProgress.setState({ inFlight: null });
  });

  it("goes on after a hero that failed and warns once", async () => {
    restoreHero = (hero) => (hero === "Haze" ? "failed" : "restored");
    await restoreAll();
    expect(tried).toEqual(HEROES);
    expect(warnings).toHaveLength(1);
    expect(useOwnSkinsProgress.getState().progress).toBeNull();
  });

  it("changes nothing while the game runs", async () => {
    gameRunning = true;
    await restoreAll();
    expect(tried).toEqual([]);
  });

  it.each([
    ["the game starts", () => (gameRunning = true)],
    ["a launch starts", () => useLaunchProgress.setState({ inFlight: 1 })],
  ])("stops after the current hero once %s", async (_when, start) => {
    restoreHero = () => {
      start();
      return "restored";
    };
    await restoreAll();
    expect(tried).toEqual(["Abrams"]);
  });

  it("waits for a squad skin swap that is under way", async () => {
    const swap = Promise.withResolvers<null>();
    setReceptionCycle(async () => {
      await swap.promise;
      tried.push("squad swap");
      return { kind: "blocked" };
    });
    const cycle = requestReception("change");
    const restoring = restoreAll();
    swap.resolve(null);
    await Promise.all([cycle, restoring]);
    expect(tried).toEqual(["squad swap", ...HEROES]);
  });
});
