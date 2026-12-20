import { beforeEach, describe, expect, it, mock } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SQUADS_HUD_LINK } from "@/lib/constants";

type Mod = { remoteUrl: string };
const emptyStore = () => ({
  hotSwapEnabled: false,
  experimentalFeatures: { squads: false },
  friendSkinRecords: new Array<{ heroKey: string }>(),
  ownSkinPicks: new Array<{ heroKey: string }>(),
  localMods: new Array<Mod>(),
  profiles: { other: { mods: new Array<Mod>() } },
});
let store = emptyStore();
const dialog = { open: false };
let platform = "windows";

mock.module("@tauri-apps/plugin-os", () => ({ platform: () => platform }));
mock.module("@/lib/store", () => ({
  usePersistedStore: <T,>(select: (state: typeof store) => T): T =>
    select(store),
}));
mock.module("@/lib/wardrobe-dialog", () => ({
  useWardrobeDialog: <T,>(select: (state: typeof dialog) => T): T =>
    select(dialog),
}));

const { useSkinRuntimes } = await import("./use-skin-runtimes");

const activeRuntimes = () => {
  const results: ReturnType<typeof useSkinRuntimes>[] = [];
  const Probe = () => {
    results.push(useSkinRuntimes());
    return null;
  };
  renderToStaticMarkup(<Probe />);
  return results.at(-1);
};

describe("skin runtime activation", () => {
  beforeEach(() => {
    platform = "windows";
    dialog.open = false;
    store = emptyStore();
  });

  it("leaves both runtimes idle when only ordinary mods are installed", () => {
    store.localMods.push({ remoteUrl: "https://gamebanana.com/mods/123" });
    expect(activeRuntimes()).toEqual({ skins: false, squads: false });
  });

  it("starts local next-match skins without Squads on supported systems", () => {
    store.hotSwapEnabled = true;
    expect(activeRuntimes()).toEqual({ skins: true, squads: false });
    platform = "linux";
    expect(activeRuntimes()).toEqual({ skins: false, squads: false });
  });

  it("starts local skin handling before the first quick pick", () => {
    dialog.open = true;
    expect(activeRuntimes()).toEqual({ skins: true, squads: false });
  });

  it.each([
    "friendSkinRecords",
    "ownSkinPicks",
  ] satisfies (keyof typeof store)[])(
    "resumes %s without enabling sharing",
    (key) => {
      store[key].push({ heroKey: "graves" });
      expect(activeRuntimes()).toEqual({ skins: true, squads: false });
    },
  );

  it("starts cleanup when the only portrait HUD is in another profile", () => {
    store.profiles.other.mods.push({ remoteUrl: SQUADS_HUD_LINK });
    expect(activeRuntimes()).toEqual({ skins: true, squads: false });
  });

  it("starts both runtimes for Squads even with next-match skins off", () => {
    store.experimentalFeatures.squads = true;
    expect(activeRuntimes()).toEqual({ skins: true, squads: true });
  });
});
