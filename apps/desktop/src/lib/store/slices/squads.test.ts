import { describe, expect, it } from "bun:test";
import { MAX_MAIN_HEROES } from "@deadlock-mods/shared";
import { create } from "zustand";
import type { ProvenanceRecord } from "@/lib/squads/provenance";
import { createProfileId } from "@/types/profiles";
import {
  createSquadsSlice,
  selectAllowNsfwFromSquads,
  selectMemberReception,
  type SquadsState,
} from "./squads";

const STEAM_ID = "76561198000000001";
const createTestStore = () => create<SquadsState>()(createSquadsSlice);

describe("sync server slice", () => {
  it("starts with nothing shared, the playing status shown and next-match skins off", () => {
    expect(createTestStore().getState()).toMatchObject({
      syncServerUrl: null,
      shareSkins: false,
      showWhenInGame: true,
      allowNsfwFromSquads: false,
      receptionDefault: null,
      onlyWhenOnline: true,
      syncDisplayName: null,
      launchMissingSkins: "download",
      downloadInBackground: true,
      hotSwapEnabled: false,
      hotSwapMatchmakingGuard: true,
      squadsIconHud: true,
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

  it("remembers the download choices across a server change", () => {
    const store = createTestStore();
    store.getState().setLaunchMissingSkins("ask");
    store.getState().setDownloadInBackground(false);
    store.getState().setSyncServerUrl("https://other.example.com");
    expect(store.getState().launchMissingSkins).toBe("ask");
    expect(store.getState().downloadInBackground).toBe(false);

    store.getState().setLaunchMissingSkins("download");
    expect(store.getState().launchMissingSkins).toBe("download");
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

  it("blocks NSFW squad skins by default and drops the opt-in when the server changes", () => {
    const store = createTestStore();
    expect(store.getState().allowNsfwFromSquads).toBe(false);

    store.getState().setSyncServerUrl("https://sync.example.com");
    store.getState().setAllowNsfwFromSquads(true);
    store.getState().setSyncServerUrl("https://sync.example.com");
    expect(store.getState().allowNsfwFromSquads).toBe(true);

    store.getState().setSyncServerUrl("https://other.example.com");
    expect(store.getState().allowNsfwFromSquads).toBe(false);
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

  it("receives skins from a member in ask mode until told otherwise", () => {
    const store = createTestStore();
    expect(selectMemberReception(store.getState(), "squad", STEAM_ID)).toBe(
      "ask",
    );

    store.getState().setReceptionDefault("ask");
    store.getState().setMemberReception("squad", STEAM_ID, "auto");
    expect(selectMemberReception(store.getState(), "squad", STEAM_ID)).toBe(
      "auto",
    );
    expect(selectMemberReception(store.getState(), "other", STEAM_ID)).toBe(
      "ask",
    );
    expect(
      selectMemberReception(store.getState(), "squad", "76561198000000002"),
    ).toBe("ask");
  });

  it("forgets reception choices, presence and the sent name when the server changes", () => {
    const store = createTestStore();
    store.getState().setSyncServerUrl("https://sync.example.com");
    store.getState().setReceptionDefault("auto");
    store.getState().setMemberReception("squad", STEAM_ID, "auto");
    store.getState().setOnlyWhenOnline(false);
    store.getState().setSyncDisplayName("Alice");
    store.getState().setSyncServerUrl("https://sync.example.com");
    expect(selectMemberReception(store.getState(), "squad", STEAM_ID)).toBe(
      "auto",
    );
    expect(store.getState().onlyWhenOnline).toBe(false);
    expect(store.getState().syncDisplayName).toBe("Alice");

    store.getState().setSyncServerUrl("https://other.example.com");
    expect(selectMemberReception(store.getState(), "squad", STEAM_ID)).toBe(
      "ask",
    );
    expect(store.getState()).toMatchObject({
      receptionDefault: null,
      onlyWhenOnline: true,
      syncDisplayName: null,
    });
  });

  it("never applies automatically before the first-squad question is answered", () => {
    const store = createTestStore();
    store.getState().setMemberReception("squad", STEAM_ID, "auto");
    expect(selectMemberReception(store.getState(), "squad", STEAM_ID)).toBe(
      "ask",
    );

    store.getState().setReceptionDefault("auto");
    expect(selectMemberReception(store.getState(), "squad", STEAM_ID)).toBe(
      "auto",
    );
    expect(
      selectMemberReception(store.getState(), "squad", "76561198000000002"),
    ).toBe("auto");

    store.getState().setMemberReception("squad", STEAM_ID, "ignore");
    expect(selectMemberReception(store.getState(), "squad", STEAM_ID)).toBe(
      "ignore",
    );
  });

  it("asks before receiving from a squad joined through a stranger, later joiners included, keeping ignored members ignored", () => {
    const store = createTestStore();
    const AUTO = "76561198000000002";
    const IGNORED = "76561198000000003";
    const LATER = "76561198000000004";
    store.getState().setReceptionDefault("auto");
    store.getState().setMemberReception("squad", AUTO, "auto");
    store.getState().setMemberReception("squad", IGNORED, "ignore");
    store.getState().setMemberReception("other", AUTO, "auto");

    store.getState().askBeforeReceiving("squad");
    const modeOf = (steamId: string) =>
      selectMemberReception(store.getState(), "squad", steamId);
    expect([
      modeOf(STEAM_ID),
      modeOf(AUTO),
      modeOf(IGNORED),
      modeOf(LATER),
    ]).toEqual(["ask", "ask", "ignore", "ask"]);
    expect(selectMemberReception(store.getState(), "other", AUTO)).toBe("auto");
    expect(selectMemberReception(store.getState(), "other", LATER)).toBe(
      "auto",
    );

    store.getState().setMemberReception("squad", LATER, "auto");
    expect(modeOf(LATER)).toBe("auto");

    store.getState().setReceptionDefault("ignore");
    expect(modeOf(STEAM_ID)).toBe("ignore");

    store.getState().setSyncServerUrl("https://other.example.com");
    expect(store.getState().askOnlySquads).toEqual([]);
  });

  it("keeps one record per profile, hero, member and mod, and keeps them across a server change", () => {
    const store = createTestStore();
    const pending: ProvenanceRecord = {
      profileId: createProfileId("profile-a"),
      heroKey: "Haze",
      memberId: STEAM_ID,
      placedRemoteId: "100",
      displacedRemoteIds: ["mine"],
      state: "pending",
    };
    const otherProfile = { ...pending, profileId: createProfileId("b") };
    store.getState().saveFriendSkinRecord(pending);
    store.getState().saveFriendSkinRecord(otherProfile);
    store.getState().saveFriendSkinRecord({ ...pending, state: "settled" });
    store.getState().setSyncServerUrl("https://other.example.com");
    expect(store.getState().friendSkinRecords).toEqual([
      { ...otherProfile, state: "undoing" },
      { ...pending, state: "settled" },
    ]);

    store.getState().dropFriendSkinRecord(pending);
    expect(store.getState().friendSkinRecords).toEqual([
      { ...otherProfile, state: "undoing" },
    ]);
  });

  it("marks a pending swap restore-only when the server changes or is left", () => {
    const pending: ProvenanceRecord = {
      profileId: createProfileId("a"),
      heroKey: "haze",
      memberId: STEAM_ID,
      placedRemoteId: "1",
      displacedRemoteIds: ["2"],
      state: "pending",
    };
    const settled: ProvenanceRecord = {
      ...pending,
      placedRemoteId: "3",
      state: "settled",
    };
    const store = createTestStore();
    store.getState().setSyncServerUrl("https://sync.example.com");
    store.getState().saveFriendSkinRecord(pending);
    store.getState().saveFriendSkinRecord(settled);
    store.getState().setSyncServerUrl("https://sync.example.com");
    expect(store.getState().friendSkinRecords).toEqual([pending, settled]);

    store.getState().setSyncServerUrl(null);
    expect(store.getState().friendSkinRecords).toEqual([
      { ...pending, state: "undoing" },
      settled,
    ]);
  });

  it("keeps each hero once in the kept-skin list and keeps the list across a server change", () => {
    const store = createTestStore();
    expect(store.getState().keepOwnSkinHeroes).toEqual([]);

    store.getState().setKeepOwnSkin("Haze", true);
    store.getState().setKeepOwnSkin("Haze", true);
    store.getState().setKeepOwnSkin("Wraith", true);
    store.getState().setSyncServerUrl("https://other.example.com");
    expect(store.getState().keepOwnSkinHeroes).toEqual(["Haze", "Wraith"]);

    store.getState().setKeepOwnSkin("Haze", false);
    expect(store.getState().keepOwnSkinHeroes).toEqual(["Wraith"]);
  });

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
