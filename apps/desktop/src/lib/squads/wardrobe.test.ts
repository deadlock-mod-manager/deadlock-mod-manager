import { describe, expect, it } from "bun:test";
import type { ModFileTree } from "@/types/mods";
import type { HotSwapStatus } from "./hot-swap";
import {
  loadedLook,
  type OwnSkinSource,
  pendingPickTiming,
  pickApplyProblem,
  pickNowOutcome,
  pickStatus,
  pickWaitsForClose,
  pickWornStatus,
  unavailableReason,
  wardrobeHeroLook,
  wardrobeHeroState,
  wardrobeMode,
} from "./wardrobe";

const badges = (state: ReturnType<typeof wardrobeHeroState>) =>
  state.cards.map(
    (card) =>
      `${card.remoteId ?? "default"}:${[
        card.now && "now",
        card.installed && "installed",
        card.selected && "selected",
        card.next && "next",
        card.availability !== "ready" && card.availability,
      ]
        .filter(Boolean)
        .join(",")}`,
  );

describe("loadedLook", () => {
  const shown = {
    start: new Map<string, string | null>([["Haze", "newer"]]),
    dlHideout: new Map<string, string | null>([
      ["Haze", "older"],
      ["Vindicta", null],
    ]),
  };

  it("reads only the maps the game has loaded, preferring the one with the pick", () => {
    expect([
      loadedLook("Haze", "newer", [], shown),
      loadedLook("Haze", "older", ["start"], shown),
      loadedLook("Haze", "older", ["start", "dlHideout"], shown),
      loadedLook("Haze", undefined, ["start", "dlHideout"], shown),
      loadedLook("Vindicta", null, ["dlHideout"], shown),
      loadedLook("Vindicta", null, ["start"], shown),
    ]).toEqual([undefined, "newer", "older", "newer", null, undefined]);
  });
});

const file = (name: string, archive_name: string) => ({
  name,
  path: name,
  size: 1,
  is_selected: true,
  archive_name,
});

describe("unavailableReason", () => {
  const variants: ModFileTree = {
    files: [file("red_dir.vpk", "mina.zip"), file("blue_dir.vpk", "mina.zip")],
    total_files: 2,
    has_multiple_files: true,
  };
  const single: ModFileTree = {
    files: [file("pak01_dir.vpk", "mina.zip")],
    total_files: 1,
    has_multiple_files: false,
  };

  it("asks for a version only when the download offers several", () => {
    expect(unavailableReason({}, variants)).toEqual({
      reason: "chooseVersion",
      tree: variants,
    });
    expect(unavailableReason({}, single)).toEqual({ reason: "missing" });
    expect(unavailableReason(undefined, undefined)).toEqual({
      reason: "missing",
    });
  });

  it("names critical game files before any version choice", () => {
    expect(unavailableReason({ usesCriticalPaths: true }, variants)).toEqual({
      reason: "criticalPaths",
    });
  });
});

describe("wardrobeHeroState", () => {
  const sources = new Map<string, OwnSkinSource>([
    ["launch", { source: "mounted" }],
    ["other", { source: "profile" }],
    ["third", { source: "profile" }],
    ["broken", { source: "unavailable", reason: "missing" }],
  ]);

  it("marks the launch skin as now and selected without a pick", () => {
    const state = wardrobeHeroState(
      ["launch", "other", "broken"],
      [],
      sources,
      undefined,
    );

    expect({ pending: state.pending, badges: badges(state) }).toEqual({
      pending: false,
      badges: [
        "default:",
        "launch:now,selected",
        "other:",
        "broken:unavailable",
      ],
    });
  });

  it("selects a different pick for the next match and keeps now on the launch skin", () => {
    const state = wardrobeHeroState(["launch", "other"], [], sources, "other");

    expect({ pending: state.pending, badges: badges(state) }).toEqual({
      pending: true,
      badges: ["default:", "launch:now", "other:selected,next"],
    });
  });

  it("treats picking the launch skin back as nothing pending", () => {
    const state = wardrobeHeroState(["launch", "other"], [], sources, "launch");

    expect({ pending: state.pending, badges: badges(state) }).toEqual({
      pending: false,
      badges: ["default:", "launch:now,selected", "other:"],
    });
  });

  it("makes the default look the launch state when nothing was mounted, and a pick of it pending otherwise", () => {
    const bare = wardrobeHeroState(["other"], [], sources, null);
    const dressed = wardrobeHeroState(["launch"], [], sources, null);

    expect([
      badges(bare),
      bare.pending,
      badges(dressed),
      dressed.pending,
    ]).toEqual([
      ["default:now,selected", "other:"],
      false,
      ["default:selected,next", "launch:now"],
      true,
    ]);
  });

  it("wears a pick the game has loaded now, and calls the launch skin installed", () => {
    const state = wardrobeHeroState(
      ["launch", "other"],
      [],
      sources,
      "other",
      "other",
    );

    expect({
      pending: state.pending,
      live: state.live,
      badges: badges(state),
    }).toEqual({
      pending: false,
      live: true,
      badges: ["default:", "launch:installed", "other:now,selected"],
    });
  });

  it("waits again on a newer pick while the loaded one is worn", () => {
    const state = wardrobeHeroState(
      ["launch", "other", "third"],
      [],
      sources,
      "third",
      "other",
    );

    expect({
      pending: state.pending,
      live: state.live,
      badges: badges(state),
    }).toEqual({
      pending: true,
      live: false,
      badges: [
        "default:",
        "launch:installed",
        "other:now",
        "third:selected,next",
      ],
    });
  });

  it("wears the default look a loaded pick shows", () => {
    const state = wardrobeHeroState(["launch"], [], sources, null, null);

    expect([state.live, badges(state)]).toEqual([
      true,
      ["default:now,selected", "launch:installed"],
    ]);
  });

  it("stands in installed skins and waits on every skin while the files are checked", () => {
    const state = wardrobeHeroState(
      ["launch", "other"],
      ["launch", "elsewhere"],
      undefined,
      undefined,
    );

    expect(badges(state)).toEqual([
      "default:",
      "launch:now,selected,checking",
      "other:checking",
    ]);
  });
});

const applied = (heroes: string[], hideoutPending = false): HotSwapStatus => ({
  kind: "applied",
  heroes,
  at: 0,
  hideout: { kind: hideoutPending ? "pending" : "ready" },
});

describe("wardrobeHeroLook", () => {
  const sources = new Map<string, OwnSkinSource>([
    ["launch", { source: "mounted" }],
    ["other", { source: "profile" }],
  ]);
  const look = (
    pick: string | null | undefined,
    benchRuns: boolean,
    loaded: Parameters<typeof wardrobeHeroLook>[0]["loaded"] = [],
    worn?: string | null,
  ) => {
    const state = wardrobeHeroLook({
      hero: "Haze",
      skinIds: ["launch", "other"],
      installedIds: [],
      sources,
      pick,
      benchRuns,
      loaded,
      shown: Object.fromEntries(
        loaded.map((map) => [map, new Map([["Haze", worn ?? null]])]),
      ),
    });
    return { pending: state.pending, live: state.live, badges: badges(state) };
  };

  it("puts a running bench's build next on its hero, even without a pick", () => {
    expect(look(undefined, true)).toEqual({
      pending: true,
      live: false,
      badges: [
        "default:",
        "launch:now",
        "other:",
        "skin-bench:selected,next,unavailable",
      ],
    });
  });

  it("wears the bench's build the sandbox loaded, over the user's pick", () => {
    expect(look("other", true, ["newPlayerBasics"], "skin-bench")).toEqual({
      pending: false,
      live: true,
      badges: [
        "default:",
        "launch:installed",
        "other:",
        "skin-bench:now,selected,unavailable",
      ],
    });
  });

  it("names a stopped bench's build the loaded hideout still shows", () => {
    expect([
      look("other", false, ["dlHideout"], "skin-bench"),
      look(undefined, false, ["dlHideout"], "skin-bench"),
    ]).toEqual([
      {
        pending: true,
        live: false,
        badges: [
          "default:",
          "launch:installed",
          "other:selected,next",
          "skin-bench:now,unavailable",
        ],
      },
      {
        pending: false,
        live: false,
        badges: [
          "default:",
          "launch:installed",
          "other:",
          "skin-bench:now,selected,unavailable",
        ],
      },
    ]);
  });
});

describe("pickStatus", () => {
  it("is confirmed only by an apply that named the hero", () => {
    expect([
      pickStatus("Haze", applied(["Haze"]), false).kind,
      pickStatus("Haze", applied(["Abrams"]), false).kind,
      pickStatus("Haze", applied(["Haze"]), true).kind,
      pickStatus("Haze", null, false).kind,
      pickStatus("Haze", { kind: "inUse" }, false).kind,
      pickStatus("Haze", { kind: "nothing" }, false).kind,
      pickStatus("Haze", { kind: "removing" }, false).kind,
    ]).toEqual([
      "ready",
      "waitsForClose",
      "preparing",
      "preparing",
      "inMatch",
      "waitsForClose",
      "waitsForClose",
    ]);
  });

  it("says when the hideout shows the pick only after the next match", () => {
    expect(pickStatus("Haze", applied(["Haze"], true), false).kind).toBe(
      "readyHideoutLater",
    );
  });

  it("says a pick waits out a matchmaking pause", () => {
    expect(
      (["matchmaking", "noConsoleLog"] as const).map(
        (reason) => pickStatus("Haze", { kind: "paused", reason }, false).kind,
      ),
    ).toEqual(["paused", "pausedNoLog"]);
  });

  it("tells why the hideout's copy cannot go in when the user can fix it", () => {
    const status: HotSwapStatus = {
      kind: "applied",
      heroes: ["Haze"],
      at: 0,
      hideout: { kind: "refusal", reason: "lowDiskSpace" },
    };
    expect(pickStatus("Haze", status, false)).toEqual({
      kind: "refused",
      reason: "lowDiskSpace",
    });
  });
});

const waits = (status: HotSwapStatus | null) =>
  pickWaitsForClose(pickStatus("Haze", status, false), status);

describe("pickWaitsForClose", () => {
  it("drops the next-match promise when the match's map refused the pick", () => {
    expect(waits({ kind: "refused", reason: "tooLarge" })).toBe(true);
    expect(waits({ kind: "nothing" })).toBe(true);
  });

  it("keeps it when only the hideout's copy was refused or the pick is ready", () => {
    expect(
      waits({
        kind: "applied",
        heroes: ["Haze"],
        at: 0,
        hideout: { kind: "refusal", reason: "tooLarge" },
      }),
    ).toBe(false);
    expect(waits(applied(["Haze"]))).toBe(false);
    expect(waits({ kind: "inUse" })).toBe(false);
    expect(waits(null)).toBe(false);
  });
});

describe("pickApplyProblem", () => {
  it("tells a refusal or failure only when the pick's apply set it", () => {
    const refusedBefore: HotSwapStatus = {
      kind: "refused",
      reason: "skinCollision",
    };
    expect([
      pickApplyProblem(applied(["Haze"]), refusedBefore),
      pickApplyProblem(null, { kind: "failed" }),
      pickApplyProblem(refusedBefore, refusedBefore),
      pickApplyProblem(refusedBefore, applied(["Haze"])),
      pickApplyProblem(null, null),
    ]).toEqual([
      { kind: "refused", reason: "skinCollision" },
      { kind: "failed" },
      null,
      null,
      null,
    ]);
  });
});

describe("wardrobeMode", () => {
  it("puts picks on now with the game closed, whatever the option says", () => {
    expect(wardrobeMode(false, false)).toBe("now");
    expect(wardrobeMode(false, true)).toBe("now");
  });

  it("keeps picks for the next match while the game runs with the option on", () => {
    expect(wardrobeMode(true, true)).toBe("nextMatch");
  });

  it("only shows the skins while the game runs with the option off", () => {
    expect(wardrobeMode(true, false)).toBe("view");
  });
});

describe("pickWornStatus", () => {
  it("is applied once the hero wears only the pick", () => {
    expect(pickWornStatus("a", ["a"])).toEqual({ kind: "applied" });
    expect(pickWornStatus(null, [])).toEqual({ kind: "applied" });
  });

  it("is not applied while the hero still wears something else", () => {
    expect(pickWornStatus("a", [])).toEqual({ kind: "notApplied" });
    expect(pickWornStatus("a", ["a", "b"])).toEqual({ kind: "notApplied" });
    expect(pickWornStatus(null, ["b"])).toEqual({ kind: "notApplied" });
  });
});

describe("pickNowOutcome", () => {
  it("is applied once the hero wears the pick", () => {
    expect(pickNowOutcome("a", ["b"], ["a"], false)).toEqual({
      status: { kind: "applied" },
      drop: false,
    });
  });

  it("drops a pick that changed nothing, so it never lands later", () => {
    expect(pickNowOutcome("a", ["b"], ["b"], true)).toEqual({
      status: { kind: "notApplied" },
      drop: true,
    });
  });

  it("keeps a pick stopped halfway to finish at the next close", () => {
    expect(pickNowOutcome("a", ["b"], [], true)).toEqual({
      status: { kind: "waitsForClose" },
      drop: false,
    });
  });

  it("tells a failed pick the apply already dropped", () => {
    expect(pickNowOutcome("a", ["b"], [], false)).toEqual({
      status: { kind: "notApplied" },
      drop: false,
    });
  });
});

describe("pendingPickTiming", () => {
  it("names the hideout while matchmaking or a match holds the pick", () => {
    expect(pendingPickTiming({ kind: "paused" }, false)).toBe("hideout");
    expect(pendingPickTiming({ kind: "inMatch" }, false)).toBe("hideout");
  });

  it("names the game's close when the pick waits for it", () => {
    expect(pendingPickTiming({ kind: "waitsForClose" }, true)).toBe("close");
    expect(
      pendingPickTiming({ kind: "refused", reason: "tooLarge" }, true),
    ).toBe("close");
  });

  it("promises no moment while skin changes are off or failed", () => {
    expect(pendingPickTiming({ kind: "pausedNoLog" }, false)).toBe("later");
    expect(pendingPickTiming({ kind: "failed" }, false)).toBe("later");
  });

  it("keeps the next match for a pick on its way", () => {
    expect(pendingPickTiming({ kind: "ready" }, false)).toBe("nextMatch");
    expect(pendingPickTiming({ kind: "preparing" }, false)).toBe("nextMatch");
    expect(pendingPickTiming(null, false)).toBe("nextMatch");
  });
});
