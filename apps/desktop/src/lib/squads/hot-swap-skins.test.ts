import { describe, expect, it } from "bun:test";
import { ModStatus } from "@/types/mods";
import { createProfileId } from "@/types/profiles";
import { hotSwapSkins, hotSwapStep, nextMatchHeroes } from "./hot-swap-skins";
import type {
  InstallAction,
  ReconcileAction,
  ReconciliationPlan,
} from "./reconcile.types";

const install = (
  heroKey: string,
  remoteId: string,
  memberId = "alice",
): InstallAction => ({
  kind: "install",
  mod: { remoteId, submissionType: "mod" },
  record: {
    profileId: createProfileId("default"),
    heroKey,
    memberId,
    placedRemoteId: remoteId,
    displacedRemoteIds: [],
    swapPending: true,
  },
  uninstall: [],
});

const defer = (action: InstallAction): ReconcileAction => ({
  kind: "defer",
  action,
});

const propose = (key: string, action: InstallAction): ReconcileAction => ({
  kind: "propose",
  key,
  install: action,
  needsDownload: false,
  replacesOwnSkin: false,
});

const downloaded = (remoteId: string, usesCriticalPaths = false) => ({
  remoteId,
  status: ModStatus.Downloaded,
  usesCriticalPaths,
});

const heroes = (plan: ReconciliationPlan, accepted: string[] = []) => {
  const skins = hotSwapSkins(plan, (key) => accepted.includes(key), [
    downloaded("haze-skin"),
    downloaded("vindicta-skin"),
    downloaded("critical-skin", true),
    { remoteId: "installed-skin", status: ModStatus.Installed },
    { remoteId: "loading-skin", status: ModStatus.Downloading },
  ]);
  return {
    ready: skins.ready.map((skin) => `${skin.heroKey}:${skin.mod.remoteId}`),
    notDownloaded: skins.notDownloaded.map((skin) => skin.mod.remoteId),
  };
};

describe("hotSwapSkins", () => {
  it("shows deferred installs of skins on this PC", () => {
    expect(heroes([defer(install("Haze", "haze-skin"))])).toEqual({
      ready: ["Haze:haze-skin"],
      notDownloaded: [],
    });
  });

  it("leaves out installs that are not deferred, which run before launch", () => {
    expect(heroes([install("Haze", "haze-skin")]).ready).toEqual([]);
  });

  it("shows accepted proposals and leaves unanswered ones out", () => {
    const plan = [
      propose("p-haze", install("Haze", "haze-skin")),
      propose("p-vindicta", install("Vindicta", "vindicta-skin")),
    ];
    expect(heroes(plan, ["p-vindicta"]).ready).toEqual([
      "Vindicta:vindicta-skin",
    ]);
  });

  it("keeps one skin per hero", () => {
    const plan = [
      defer(install("Haze", "haze-skin", "alice")),
      defer(install("Haze", "installed-skin", "bob")),
    ];
    expect(heroes(plan).ready).toEqual(["Haze:haze-skin"]);
  });

  it("sets skins that still need a download apart", () => {
    const plan = [
      defer(install("Haze", "loading-skin")),
      defer(install("Vindicta", "unknown-skin")),
    ];
    expect(heroes(plan)).toEqual({
      ready: [],
      notDownloaded: ["loading-skin", "unknown-skin"],
    });
  });

  it("never shows a mod that cannot go on unattended", () => {
    expect(heroes([defer(install("Haze", "critical-skin"))])).toEqual({
      ready: [],
      notDownloaded: [],
    });
  });

  it("ignores deferred restores", () => {
    const { record } = install("Haze", "haze-skin");
    const restore: ReconcileAction = {
      kind: "defer",
      action: { kind: "restore", record, uninstall: [], reinstall: [] },
    };
    expect(heroes([restore]).ready).toEqual([]);
  });
});

describe("hotSwapStep", () => {
  it("does nothing while the game is closed", () => {
    expect(hotSwapStep(false, true, 1)).toBe("none");
    expect(hotSwapStep(false, false, 0)).toBe("none");
  });

  it("removes while the option is off, even when skins are waiting", () => {
    expect(hotSwapStep(true, false, 1)).toBe("remove");
    expect(hotSwapStep(true, false, null)).toBe("remove");
  });

  it("leaves the next match alone when the cycle could not tell", () => {
    expect(hotSwapStep(true, true, null)).toBe("none");
  });

  it("removes when no hero changes and applies otherwise", () => {
    expect(hotSwapStep(true, true, 0)).toBe("remove");
    expect(hotSwapStep(true, true, 1)).toBe("apply");
  });
});

const friend = (heroKey: string, remoteId: string) => ({
  heroKey,
  memberId: "alice",
  mod: { remoteId, submissionType: "mod" as const },
});

describe("nextMatchHeroes", () => {
  const mounted = new Map([
    ["Haze", ["haze-launch"]],
    ["Vindicta", ["vindicta-launch"]],
  ]);
  const summary = (
    friends: ReturnType<typeof friend>[],
    own: { heroKey: string; remoteId: string | null }[],
  ) =>
    nextMatchHeroes(friends, own, mounted).map(
      (hero) =>
        `${hero.heroKey}:${hero.show}-${hero.hide.join(",")}${hero.friend ? ":friend" : ""}`,
    );

  it("lets an own pick beat a friend's skin for the same hero", () => {
    expect(
      summary(
        [friend("Haze", "friend-haze"), friend("Vindicta", "friend-vindicta")],
        [{ heroKey: "Haze", remoteId: "own-haze" }],
      ),
    ).toEqual([
      "Haze:own-haze-haze-launch",
      "Vindicta:friend-vindicta-vindicta-launch:friend",
    ]);
  });

  it("hides the launch skin for the default look", () => {
    expect(summary([], [{ heroKey: "Haze", remoteId: null }])).toEqual([
      "Haze:null-haze-launch",
    ]);
  });

  it("changes nothing for a pick that is the launch skin", () => {
    expect(
      summary(
        [friend("Haze", "friend-haze")],
        [{ heroKey: "Haze", remoteId: "haze-launch" }],
      ),
    ).toEqual([]);
  });

  it("hides nothing on a hero without a launch skin", () => {
    expect(
      summary(
        [],
        [
          { heroKey: "Paradox", remoteId: "own-paradox" },
          { heroKey: "Lash", remoteId: null },
        ],
      ),
    ).toEqual(["Paradox:own-paradox-"]);
  });

  it("ships a launch skin picked over its mounted sibling", () => {
    expect(
      nextMatchHeroes(
        [],
        [{ heroKey: "Haze", remoteId: "a" }],
        new Map([["Haze", ["a", "b"]]]),
      ).map((hero) => `${hero.heroKey}:${hero.show}-${hero.hide.join(",")}`),
    ).toEqual(["Haze:a-b"]);
  });
});
