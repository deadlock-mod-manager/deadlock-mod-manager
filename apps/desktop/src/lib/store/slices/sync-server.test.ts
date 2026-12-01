import { describe, expect, it } from "bun:test";
import { MAX_MAIN_HEROES } from "@deadlock-mods/shared";
import { create } from "zustand";
import {
  createSyncServerSlice,
  selectAllowNsfwFromSquads,
  type SyncServerState,
} from "./sync-server";

const createTestStore = () => create<SyncServerState>()(createSyncServerSlice);

describe("sync server slice", () => {
  it("starts with nothing shared and the playing status shown", () => {
    expect(createTestStore().getState()).toMatchObject({
      syncServerUrl: null,
      shareSkins: false,
      showWhenInGame: true,
      allowNsfwFromSquads: false,
      syncDisplayName: null,
    });
  });

  it("keeps the display name when the same server is saved again", () => {
    const store = createTestStore();
    store.getState().setSyncServerUrl("https://sync.example.com");
    store.getState().setSyncDisplayName("Haze main");
    store.getState().setSyncServerUrl("https://sync.example.com");
    expect(store.getState().syncDisplayName).toBe("Haze main");
  });

  it("forgets the display name when the server changes or is cleared", () => {
    const store = createTestStore();
    store.getState().setSyncServerUrl("https://sync.example.com");
    store.getState().setSyncDisplayName("Haze main");
    store.getState().setSyncServerUrl("https://other.example.com");
    expect(store.getState().syncDisplayName).toBeNull();

    store.getState().setSyncDisplayName("Haze main");
    store.getState().setSyncServerUrl(null);
    expect(store.getState()).toMatchObject({
      syncServerUrl: null,
      syncDisplayName: null,
    });
  });

  it("keeps sharing when the same server is saved again", () => {
    const store = createTestStore();
    store.getState().setSyncServerUrl("https://sync.example.com");
    store.getState().setShareSkins(true);
    store.getState().setSyncServerUrl("https://sync.example.com");
    expect(store.getState().shareSkins).toBe(true);
  });

  it("stops sharing when the server changes or is cleared", () => {
    const store = createTestStore();
    store.getState().setSyncServerUrl("https://sync.example.com");
    store.getState().setShareSkins(true);
    store.getState().setSyncServerUrl("https://other.example.com");
    expect(store.getState().shareSkins).toBe(false);

    store.getState().setShareSkins(true);
    store.getState().setSyncServerUrl(null);
    expect(store.getState().syncServerUrl).toBeNull();
    expect(store.getState().shareSkins).toBe(false);
  });

  it("shows the playing status again when the server changes", () => {
    const store = createTestStore();
    store.getState().setSyncServerUrl("https://sync.example.com");
    store.getState().setShowWhenInGame(false);
    store.getState().setSyncServerUrl("https://sync.example.com");
    expect(store.getState().showWhenInGame).toBe(false);

    store.getState().setSyncServerUrl("https://other.example.com");
    expect(store.getState().showWhenInGame).toBe(true);
  });

  it.each([
    [false, false, false],
    [false, true, false],
    [true, false, true],
    [true, true, false],
  ])(
    "squad NSFW opt-in %p with the app hiding NSFW %p allows %p",
    (allowNsfwFromSquads, hideNSFW, allowed) => {
      expect(
        selectAllowNsfwFromSquads({
          allowNsfwFromSquads,
          nsfwSettings: { hideNSFW },
        }),
      ).toBe(allowed);
    },
  );

  it("caps main heroes at the limit and keeps them across a server change", () => {
    const store = createTestStore();
    expect(store.getState().mainHeroes).toEqual([]);
    const heroes = Array.from(
      { length: MAX_MAIN_HEROES + 1 },
      (_, index) => `Hero ${index}`,
    );

    store.getState().setMainHeroes(["Haze", "Haze", "Wraith"]);
    store.getState().setSyncServerUrl("https://other.example.com");
    expect(store.getState().mainHeroes).toEqual(["Haze", "Wraith"]);

    store.getState().setMainHeroes(heroes);
    expect(store.getState().mainHeroes).toHaveLength(MAX_MAIN_HEROES);
  });

  it("keeps tiers on mains only, dropping a hero's tier with the hero", () => {
    const store = createTestStore();
    expect(store.getState().mainPriorities).toEqual({});

    store
      .getState()
      .setMainHeroes(["Haze", "Wraith"], { Haze: "top", Abrams: "high" });
    expect(store.getState().mainPriorities).toEqual({ Haze: "top" });

    store.getState().setMainHeroes(["Wraith"]);
    expect(store.getState().mainPriorities).toEqual({});

    store.getState().setMainHeroes(["Haze", "Wraith"], { Wraith: "high" });
    store.getState().setMainHeroes(["Haze", "Wraith", "Abrams"]);
    expect(store.getState().mainPriorities).toEqual({ Wraith: "high" });
  });
});
