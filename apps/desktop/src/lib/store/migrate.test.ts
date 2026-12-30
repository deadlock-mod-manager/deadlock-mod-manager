import { describe, expect, it, mock } from "bun:test";

interface LoggerMock {
  withMetadata: () => LoggerMock;
  withError: () => LoggerMock;
  warn: () => void;
  error: () => void;
  info: () => void;
  debug: () => void;
}

const noop = () => {};
const loggerMock: LoggerMock = {
  withMetadata: () => loggerMock,
  withError: () => loggerMock,
  warn: noop,
  error: noop,
  info: noop,
  debug: noop,
};

mock.module("@/lib/logger", () => ({
  createLogger: () => loggerMock,
  default: loggerMock,
}));

const { LATEST_VERSION, MIGRATION_STEPS, safeMigrate } =
  await import("./migrate");

describe("safeMigrate", () => {
  it("adds taxonomy selections while preserving category, hero, and content filters", () => {
    const state = {
      modsFilters: {
        selectedCategories: ["Model Replacement"],
        selectedHeroes: ["Ivy"],
        contentType: "sound",
      },
      mapsFilters: { selectedCategories: ["Maps"] },
    };
    const expected = {
      modsFilters: { ...state.modsFilters, selectedCategoryKeys: [] },
      mapsFilters: { ...state.mapsFilters, selectedCategoryKeys: [] },
    };
    expect(safeMigrate(state, 45)).toEqual(expected);
    expect(safeMigrate(state, 45)).toEqual(expected);
  });

  it("preserves saved taxonomy selections when migration repeats", () => {
    const state = { modsFilters: { selectedCategoryKeys: ["mod:44458"] } };
    expect(safeMigrate(structuredClone(state), 45)).toEqual(state);
  });

  it("preserves legacy files and source provenance in every profile", () => {
    const source = {
      sourceKey: "accepted-origin-and-id",
      listingId: "42",
      releaseId: "r1",
      contentRevision: "1",
    };
    const mods = [
      { remoteId: "42", installedVpks: ["pak01_dir.vpk"] },
      { remoteId: "snd-42", installedVpks: ["snd-42_audio.vpk"] },
      { remoteId: "source-custom", source, installedVpks: ["pak02_dir.vpk"] },
    ];
    const state = {
      localMods: mods,
      profiles: { default: { mods }, second: { mods } },
    };
    expect(safeMigrate(structuredClone(state), 42)).toEqual(state);
  });
  it("preserves background coverage when splitting the switches", () => {
    for (const includeSidebar of [true, false]) {
      expect(safeMigrate({ appBackground: { includeSidebar } }, 41)).toEqual({
        appBackground: {
          includeSidebar,
          includeTopBar: includeSidebar,
          includeBottomBar: includeSidebar,
        },
      });
    }
  });

  it("keeps independent coverage when migration runs again", () => {
    const state = {
      appBackground: {
        includeSidebar: true,
        includeTopBar: false,
        includeBottomBar: true,
      },
    };
    expect(safeMigrate(structuredClone(state), 41)).toEqual(state);
  });

  it("adds empty groups to older profiles and preserves existing organization", () => {
    const existing = [
      { id: "group", name: "Silver", modIds: ["silver"], collapsed: true },
    ];
    const state = {
      profiles: {
        first: { mods: [] },
        second: { mods: [], modGroups: existing },
      },
    };
    expect(safeMigrate(state, 31)).toEqual({
      profiles: {
        first: { mods: [], modGroups: [] },
        second: { mods: [], modGroups: existing },
      },
    });
    expect(safeMigrate(state, 31)).toEqual(state);
  });

  it("returns persistedState as-is when not a plain object", () => {
    expect(safeMigrate(null, 0)).toBe(null);
    expect(safeMigrate("garbage", 0)).toBe("garbage");
    expect(safeMigrate([1, 2, 3], 0)).toEqual([1, 2, 3]);
  });

  it("runs every step on a fresh empty state from version 0", () => {
    const state: Record<string, unknown> = {};
    const result = safeMigrate(state, 0) as Record<string, unknown>;
    expect(result).not.toHaveProperty("linuxGpuOptimization");
    expect(result.activeCrosshairHistory).toEqual([]);
    expect(result.activeCrosshair).toBe(null);
    expect(result.crosshairFilters).toMatchObject({
      filterMode: "include",
      currentSort: "last updated",
    });
    expect(result.backupMode).toBe("always");
    expect(result.backupEnabled).toBeUndefined();
    expect(result.maxBackupCount).toBe(5);
    expect(result.fileserverPreference).toBe("default");
    expect(result.fileserverLatencyMs).toBeUndefined();
    expect(result.proxyConfig).toMatchObject({
      enabled: false,
      port: 8080,
      protocol: "http",
    });
    expect(result.heroParserIntervalSeconds).toBe(30);
  });

  it("skips steps whose target is <= fromVersion", () => {
    const state = {
      proxyConfig: { enabled: true, host: "myhost", port: 1234 },
    };
    const result = safeMigrate(state, 18) as Record<string, unknown>;
    // v15->v16 step should NOT have run, leaving the user's proxy intact.
    expect(result.proxyConfig).toEqual({
      enabled: true,
      host: "myhost",
      port: 1234,
    });
    // v18->v19 should have added the new field.
    expect(result.heroParserIntervalSeconds).toBe(30);
  });

  it("preserves user values when re-running idempotent steps after version bump", () => {
    // Real-world scenario: user is at v15 with populated state. The persist
    // version bump 18->19 means steps 16-19 run on this state.
    const state = {
      proxyConfig: {
        enabled: true,
        host: "10.0.0.1",
        port: 9999,
        protocol: "socks5",
        authEnabled: true,
        username: "u",
        password: "p",
        noProxy: "localhost",
      },
      backupEnabled: false,
      maxBackupCount: 99,
      fileserverPreference: "auto",
      fileserverLatencyMs: { server1: 42 },
      linuxGpuOptimization: "off",
      heroParserIntervalSeconds: 5,
    };
    const result = safeMigrate(state, 15) as Record<string, unknown>;
    expect(result.proxyConfig).toEqual(state.proxyConfig);
    expect(result.backupMode).toBe("off");
    expect(result.maxBackupCount).toBe(99);
    expect(result.fileserverPreference).toBe("auto");
    expect(result).not.toHaveProperty("linuxGpuOptimization");
    expect(result.heroParserIntervalSeconds).toBe(5);
  });

  it("v34 resets a pinned fileserver to the default link", () => {
    const result = safeMigrate(
      { fileserverPreference: "1234", fileserverLatencyMs: { "1234": 30 } },
      33,
    ) as Record<string, unknown>;
    expect(result.fileserverPreference).toBe("default");
    expect(result.fileserverLatencyMs).toBeUndefined();
  });

  it("v26 namespaces sound identities across every persisted reference", () => {
    const state = {
      localMods: [
        { remoteId: "42", isAudio: true, status: "installed" },
        { remoteId: "42", isAudio: false, status: "installed" },
        { remoteId: "99", isAudio: true, status: "installed" },
      ],
      hiddenHeroMods: { "42": true, "7": true },
      favorites: ["42", "7", "snd-42"],
      perItemNSFWOverrides: { "42": false, "7": true },
      profiles: {
        default: {
          enabledMods: {
            "42": { remoteId: "42", enabled: true },
            "7": { remoteId: "7", enabled: true },
          },
          mods: [{ remoteId: "99", isAudio: true }],
        },
      },
      stagedServers: {
        server: { requiredModIds: ["42", "7", "snd-42"] },
      },
      scrollPositions: { "/mods/42": 120, "/mods/7": 20 },
    };

    const migrated = safeMigrate(state, 25) as typeof state & {
      pendingIdentityMigrations: Array<{ from: string; to: string }>;
    };

    expect(migrated.localMods.map((mod) => mod.remoteId)).toEqual([
      "snd-42",
      "42",
      "snd-99",
    ]);
    expect(Object.entries(migrated.hiddenHeroMods).sort()).toEqual(
      Object.entries({ "snd-42": true, "7": true }).sort(),
    );
    expect(migrated.favorites).toEqual(["snd-42", "7"]);
    expect(Object.entries(migrated.perItemNSFWOverrides).sort()).toEqual(
      Object.entries({
        "snd-42": false,
        "7": true,
      }).sort(),
    );
    expect(
      Object.entries(migrated.profiles.default.enabledMods).sort(),
    ).toEqual(
      Object.entries({
        "snd-42": { remoteId: "snd-42", enabled: true },
        "7": { remoteId: "7", enabled: true },
      }).sort(),
    );
    expect(migrated.profiles.default.mods[0].remoteId).toBe("snd-99");
    expect(migrated.stagedServers.server.requiredModIds).toEqual([
      "snd-42",
      "7",
    ]);
    expect(Object.entries(migrated.scrollPositions).sort()).toEqual(
      Object.entries({
        "/mods/snd-42": 120,
        "/mods/7": 20,
      }).sort(),
    );
    expect(migrated.pendingIdentityMigrations).toEqual([
      { from: "42", to: "snd-42" },
      { from: "99", to: "snd-99" },
    ]);
  });

  it("v37 queues bare favorites for the catalog sound check", () => {
    expect(
      safeMigrate({ favorites: ["42", "snd-7", "local-abc"] }, 36),
    ).toMatchObject({ pendingSoundFavoriteChecks: ["42"] });
  });

  it("v26 preserves pending disk work when rerun after state identities changed", () => {
    const state = {
      localMods: [{ remoteId: "snd-42", isAudio: true }],
      pendingIdentityMigrations: [{ from: "42", to: "snd-42" }],
    };

    expect(safeMigrate(state, 25)).toMatchObject({
      localMods: [{ remoteId: "snd-42", isAudio: true }],
      pendingIdentityMigrations: [{ from: "42", to: "snd-42" }],
    });
  });

  it("snapshot+revert: a malformed value that breaks one step doesn't poison later steps", () => {
    // Force the v9->v10 step to encounter a non-plain `localMods` entry. We
    // can do that by giving `localMods` a wrong shape that the guarded code
    // skips. To actually exercise the catch path, we monkey-patch one step's
    // apply() to throw and verify state is reverted.
    const stepIndex = MIGRATION_STEPS.findIndex(
      (s) => s.label === "add-backup-settings",
    );
    const originalApply = MIGRATION_STEPS[stepIndex].apply;
    let didThrow = false;
    (MIGRATION_STEPS as unknown as Array<{ apply: typeof originalApply }>)[
      stepIndex
    ].apply = (s) => {
      s.partialMutation = "should-be-reverted";
      didThrow = true;
      throw new Error("simulated step failure");
    };

    try {
      const state: Record<string, unknown> = {
        gamePath: "/games/deadlock",
      };
      const result = safeMigrate(state, 11) as Record<string, unknown>;
      // The throwing step's partial mutation should have been reverted.
      expect(result.partialMutation).toBeUndefined();
      // gamePath survives.
      expect(result.gamePath).toBe("/games/deadlock");
      // Subsequent steps still ran.
      expect(result.fileserverPreference).toBe("default");
      expect(result.heroParserIntervalSeconds).toBe(30);
      expect(didThrow).toBe(true);
    } finally {
      (MIGRATION_STEPS as unknown as Array<{ apply: typeof originalApply }>)[
        stepIndex
      ].apply = originalApply;
    }
  });

  it("LATEST_VERSION matches the highest step target", () => {
    const max = Math.max(...MIGRATION_STEPS.map((s) => s.to));
    expect(LATEST_VERSION).toBe(max);
    expect(LATEST_VERSION).toBe(56);
  });

  it.each([true, false])(
    "only carries over active next-match skins with squadsIconHud=%j",
    (squadsIconHud) => {
      const pick = { profileId: "default", heroKey: "Haze", remoteId: null };
      for (const squads of [true, false]) {
        for (const hotSwapEnabled of [true, false]) {
          const state = {
            activeProfileId: "default",
            experimentalFeatures: { squads },
            hotSwapEnabled,
            hotSwapMatchmakingGuard: false,
            squadsIconHud,
            ownSkinPicks: [pick, { ...pick, profileId: "other" }],
            shareSkins: true,
          };
          const enabled = squads && hotSwapEnabled;
          const expected = {
            ...state,
            hotSwapEnabled: enabled,
            squadsIconHud: enabled && squadsIconHud,
            ownSkinPicks: enabled ? [pick] : [],
          };
          expect(safeMigrate(state, 51)).toEqual(expected);
          expect(safeMigrate(state, 51)).toEqual(expected);
        }
      }
    },
  );

  it("limits the old Forge permission to the two previously accepted origins", () => {
    const state = { forgeInstallEnabled: true };
    const expected = {
      builderGrants: [
        {
          id: "deadlockforge",
          origins: [
            "https://deadlockforge.net",
            "https://www.deadlockforge.net",
          ],
        },
      ],
    };
    expect(safeMigrate(state, 50)).toEqual(expected);
    expect(safeMigrate(state, 50)).toEqual(expected);
    for (const value of [false, "true", 1, null]) {
      expect(safeMigrate({ forgeInstallEnabled: value }, 50)).toEqual({
        builderGrants: [],
      });
    }
    expect(
      safeMigrate({ forgeInstallEnabled: true, builderGrants: [] }, 50),
    ).toEqual({ builderGrants: [] });
  });

  it("v25 (themes switch): drops the leftover enabledPlugins.themes entry", () => {
    const state = { enabledPlugins: { themes: false, discord: true } };

    expect(safeMigrate(state, 24)).toStrictEqual({
      enabledPlugins: { discord: true },
    });
  });

  it("v25 (themes switch): tolerates a missing enabledPlugins map", () => {
    expect(safeMigrate({}, 24)).toStrictEqual({});
  });

  it("v39 (background setting): keeps an enabled plugin's image and drops the plugins", () => {
    const state = {
      enabledPlugins: { background: true, flashbang: true },
      pluginSettings: {
        background: {
          sourceType: "local",
          imageUrl: "https://example.com/old.png",
          imageData: "data:image/png;base64,AAAA",
          opacity: 40,
          blur: 3,
          includeSidebar: true,
        },
        flashbang: { chance: 50 },
      },
    };

    expect(safeMigrate(state, 38)).toStrictEqual({
      enabledPlugins: {},
      pluginSettings: {},
      appBackground: {
        image: "data:image/png;base64,AAAA",
        opacity: 40,
        blur: 3,
        includeSidebar: true,
        includeTopBar: true,
        includeBottomBar: true,
      },
    });
  });

  it("v39 (background setting): drops a disabled plugin's image", () => {
    const state = {
      enabledPlugins: { background: false },
      pluginSettings: { background: { imageUrl: "https://example.com/a.png" } },
    };

    expect(safeMigrate(state, 38)).toStrictEqual({
      enabledPlugins: {},
      pluginSettings: {},
    });
  });

  it("v40 (stats setting): keeps a user who turned Player Stats off opted out", () => {
    const state = {
      experimentalFeatures: {
        "custom-maps": true,
        "player-stats": false,
        "live-scoreboard": true,
      },
    };

    expect(safeMigrate(state, 39)).toStrictEqual({
      experimentalFeatures: { "custom-maps": true, plugins: false },
      features: { stats: false },
    });
  });

  it("v47 (remove occult geometry): drops both toggles", () => {
    expect(
      safeMigrate(
        { showOccultGeometry: false, animateOccultGeometry: true },
        46,
      ),
    ).toStrictEqual({});
  });

  it("v48 (optional features): moves Player Stats into the Stats feature", () => {
    expect(
      safeMigrate(
        { playerStatsEnabled: false, features: { crosshairs: false } },
        47,
      ),
    ).toStrictEqual({ features: { crosshairs: false, stats: false } });
    expect(safeMigrate({ playerStatsEnabled: true }, 47)).toStrictEqual({});
  });

  it("v49 (graduate flags): drops the graduated flags and the tour dismissal", () => {
    expect(
      safeMigrate(
        {
          experimentalTourDismissed: true,
          experimentalFeatures: {
            "profile-management": false,
            "profile-sharing": false,
            "conflict-detection": false,
            plugins: true,
          },
        },
        48,
      ),
    ).toStrictEqual({ experimentalFeatures: { plugins: true } });
  });

  it("v50 (friend skin record state): folds the swap flags into one state", () => {
    expect(
      safeMigrate(
        {
          friendSkinRecords: [
            { heroKey: "haze", swapPending: false },
            { heroKey: "wraith", swapPending: true },
            { heroKey: "lash", swapPending: true, restoreOnly: true },
            { heroKey: "vyper", state: "pending" },
          ],
        },
        49,
      ),
    ).toStrictEqual({
      friendSkinRecords: [
        { heroKey: "haze", state: "settled" },
        { heroKey: "wraith", state: "pending" },
        { heroKey: "lash", state: "undoing" },
        { heroKey: "vyper", state: "pending" },
      ],
    });
  });

  describe("specific step idempotency", () => {
    it("v3 (foldername): preserves existing folderName even if non-default profile", () => {
      const state: Record<string, unknown> = {
        profiles: {
          myProfile: {
            id: "myProfile",
            name: "Custom Name",
            folderName: "preexisting_folder",
          },
        },
      };
      const result = safeMigrate(state, 2) as Record<string, unknown>;
      const profiles = result.profiles as Record<
        string,
        { folderName: string }
      >;
      expect(profiles.myProfile.folderName).toBe("preexisting_folder");
    });

    it("v3 (foldername): generates folderName when missing on non-default profile", () => {
      const state: Record<string, unknown> = {
        profiles: {
          p1: { id: "p1", name: "My Profile" },
        },
      };
      const result = safeMigrate(state, 2) as Record<string, unknown>;
      const profiles = result.profiles as Record<
        string,
        { folderName: string }
      >;
      expect(profiles.p1.folderName).toBe("p1_my-profile");
    });

    it("v9 (filter rename): does not overwrite an already-renamed hideNSFW default", () => {
      const state: Record<string, unknown> = {
        modsFilters: { showNSFW: true, hideOutdated: false },
      };
      const result = safeMigrate(state, 8) as Record<string, unknown>;
      const filters = result.modsFilters as Record<string, unknown>;
      // showNSFW renamed to hideNSFW=false (default), since user hadn't set hideNSFW.
      expect(filters.hideNSFW).toBe(false);
      // hideOutdated user-value preserved.
      expect(filters.hideOutdated).toBe(false);
      expect(filters.showNSFW).toBeUndefined();
    });

    it("v15 (audio/map quick filter): converts hideAudio=true to audioQuickFilter=exclude exactly once", () => {
      const state: Record<string, unknown> = {
        modsFilters: { hideAudio: true, hideMap: true },
      };
      const result = safeMigrate(state, 14) as Record<string, unknown>;
      const filters = result.modsFilters as Record<string, unknown>;
      // v27 then folds the "exclude" quick filters into the Mods tab.
      expect(filters.contentType).toBe("mod");
      expect(filters.hideAudio).toBeUndefined();
      expect(filters.hideMap).toBeUndefined();
    });

    it("v15: preserves an already-set audioQuickFilter when re-running on hidden migration", () => {
      const state: Record<string, unknown> = {
        modsFilters: { audioQuickFilter: "only", mapQuickFilter: "off" },
      };
      const result = safeMigrate(state, 14) as Record<string, unknown>;
      const filters = result.modsFilters as Record<string, unknown>;
      expect(filters.contentType).toBe("sound");
    });

    it("v27 (content type): turns an only-quick-filter into its tab", () => {
      const mapsOnly = safeMigrate(
        { modsFilters: { audioQuickFilter: "off", mapQuickFilter: "only" } },
        26,
      ) as Record<string, unknown>;
      expect(mapsOnly.modsFilters).toEqual({
        contentType: "map",
        selectedCategoryKeys: [],
      });

      const alreadySet = safeMigrate(
        {
          modsFilters: {
            contentType: "wip",
            audioQuickFilter: "only",
          },
        },
        26,
      ) as Record<string, unknown>;
      expect(alreadySet.modsFilters).toEqual({
        contentType: "wip",
        selectedCategoryKeys: [],
      });
    });

    it("v36 (rolling date filters): maps the old presets to rolling windows", () => {
      const result = safeMigrate(
        {
          modsFilters: {
            timePeriod: "past 3 months",
            addedFilter: { period: "week", from: "", to: "" },
          },
        },
        35,
      ) as Record<string, unknown>;
      expect(result.modsFilters).toEqual({
        updatedFilter: { period: "1y", from: "", to: "" },
        addedFilter: { period: "7d", from: "", to: "" },
        selectedCategoryKeys: [],
      });
    });

    it("v29 (albums to collections): moves the Albums tab to Collections", () => {
      const result = safeMigrate(
        { modsFilters: { contentType: "album" } },
        28,
      ) as Record<string, unknown>;
      expect(result.modsFilters).toEqual({
        contentType: "collection",
        selectedCategoryKeys: [],
      });
    });

    it("v23 (telemetry settings): adds default telemetrySettings when missing", () => {
      const state: Record<string, unknown> = {};
      const result = safeMigrate(state, 22) as Record<string, unknown>;
      expect(result.telemetrySettings).toEqual({
        analyticsEnabled: false,
        hasSeenTelemetryPrompt: false,
      });
    });

    it("v23 (telemetry settings): does not overwrite existing telemetrySettings", () => {
      const state: Record<string, unknown> = {
        telemetrySettings: {
          analyticsEnabled: true,
          hasSeenTelemetryPrompt: true,
        },
      };
      const result = safeMigrate(state, 22) as Record<string, unknown>;
      expect(result.telemetrySettings).toEqual({
        analyticsEnabled: true,
        hasSeenTelemetryPrompt: true,
      });
    });
  });
});

it("keeps plugins opt-in without changing other experiments or an existing choice", () => {
  expect(
    safeMigrate({ experimentalFeatures: { "custom-maps": true } }, 40),
  ).toMatchObject({
    experimentalFeatures: { "custom-maps": true, plugins: false },
  });
  expect(
    safeMigrate({ experimentalFeatures: { plugins: true } }, 40),
  ).toMatchObject({ experimentalFeatures: { plugins: true } });
});

it("moves saved Discord text into an active preset", () => {
  const pair = (details = "", state = "") => ({ details, state });
  const state = safeMigrate(
    {
      gamePresenceTextTemplates: {
        mainMenu: pair(),
        soloMatch: pair("{mode}!", "as {hero}"),
      },
      gamePresenceHeroOverrides: {
        haze: { soloHideout: pair("Sleepy") },
        abrams: { soloHideout: pair() },
      },
    },
    54,
  );

  expect(state).toMatchObject({
    activeGamePresencePresetId: "my-status",
    gamePresencePresets: [
      {
        id: "my-status",
        setup: {
          phases: {
            mainMenu: { details: "", largeImage: { source: "default" } },
            soloMatch: { details: "{mode}!", state: "as {hero}" },
          },
          heroOverrides: { haze: { soloHideout: { details: "Sleepy" } } },
        },
      },
    ],
  });
  expect(state).not.toHaveProperty("gamePresenceTextTemplates");
  expect(state).not.toHaveProperty(
    "gamePresencePresets.0.setup.heroOverrides.abrams",
  );
});

it("keeps the built-in Discord status when nothing was customized", () => {
  const state = safeMigrate(
    {
      gamePresenceTextTemplates: { mainMenu: { details: " ", state: "" } },
      gamePresenceHeroOverrides: {},
    },
    54,
  );
  expect(state).not.toHaveProperty("gamePresencePresets");
});
