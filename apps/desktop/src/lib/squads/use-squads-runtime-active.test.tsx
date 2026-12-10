import { beforeEach, describe, expect, it, mock } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

const store = {
  experimentalFeatures: { squads: false },
  hotSwapEnabled: false,
  friendSkinRecords: [],
  ownSkinPicks: [],
  localMods: [],
  profiles: {},
};
const dialog = { open: false };

mock.module("@/lib/store", () => ({
  usePersistedStore: <T,>(select: (state: typeof store) => T): T =>
    select(store),
}));
mock.module("@/lib/wardrobe-dialog", () => ({
  useWardrobeDialog: <T,>(select: (state: typeof dialog) => T): T =>
    select(dialog),
}));

const { useSquadsRuntimeActive } = await import("./use-squads-runtime-active");

const Probe = () => <p>{String(useSquadsRuntimeActive())}</p>;
const active = () => renderToStaticMarkup(<Probe />) === "<p>true</p>";

describe("useSquadsRuntimeActive", () => {
  beforeEach(() => {
    store.experimentalFeatures.squads = false;
    store.hotSwapEnabled = false;
    dialog.open = false;
  });

  it("stays off with both switches off, no leftovers and the Wardrobe closed", () => {
    expect(active()).toBe(false);
  });

  it("runs with the Squads switch off once next-match skins are on", () => {
    store.hotSwapEnabled = true;

    expect(active()).toBe(true);
  });

  it("runs while the Wardrobe is open, so a pick finds the cycle that puts it on", () => {
    dialog.open = true;

    expect(active()).toBe(true);
  });
});
