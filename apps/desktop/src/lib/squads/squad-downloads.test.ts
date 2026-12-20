import { describe, expect, it, mock } from "bun:test";
import { ModStatus } from "@/types/mods";
import { createProfileId } from "@/types/profiles";
import { mayTouchProfile } from "./profile-gate";
import { squadOffers } from "./offers";
import { dismissedKey } from "./reconcile";
import type { SquadMemberState } from "./reconcile.types";
import {
  holdSquadDownloads,
  leaveRunningForGame,
  mayStartSquadDownload,
  releaseSquadDownloads,
  unusedSquadDownloads,
} from "./squad-downloads";

mock.module("@tauri-apps/plugin-os", () => ({ platform: () => "windows" }));

const ACTIVE = createProfileId("active");
const OTHER = createProfileId("other");

const friend = (
  memberId: string,
  mode: SquadMemberState["mode"],
  heroes: Record<string, string>,
): SquadMemberState => ({
  memberId,
  mode,
  online: false,
  published: {
    revision: 1,
    loadout: {
      version: "1",
      heroes: Object.entries(heroes).map(([heroKey, remoteId]) => ({
        heroKey,
        mods: [{ remoteId, submissionType: "mod" }],
      })),
    },
  },
});

const squadDownload = (remoteId: string, status = ModStatus.Downloaded) => ({
  remoteId,
  status,
  downloadedForSquad: true,
});

const enabled = (remoteId: string, on: boolean) => ({
  [remoteId]: { remoteId, enabled: on },
});

const library: Parameters<typeof unusedSquadDownloads>[0]["library"] = {
  activeProfileId: ACTIVE,
  localMods: [
    squadDownload("offered"),
    squadDownload("withdrawn"),
    squadDownload("ignored"),
    squadDownload("dismissed"),
    squadDownload("kept-hero"),
    squadDownload("disabled-entry"),
    squadDownload("accepted"),
    squadDownload("placed"),
    squadDownload("favorite"),
    squadDownload("randomized"),
    squadDownload("grouped-elsewhere"),
    squadDownload("enabled-elsewhere"),
    squadDownload("in-other-profile"),
    squadDownload("installed", ModStatus.Installed),
    squadDownload("downloading", ModStatus.Downloading),
    { remoteId: "own", status: ModStatus.Downloaded },
  ],
  profiles: {
    [ACTIVE]: {
      mods: [],
      enabledMods: enabled("disabled-entry", false),
    },
    [OTHER]: {
      mods: [{ remoteId: "in-other-profile" }],
      modGroups: [{ modIds: ["grouped-elsewhere"] }],
      enabledMods: enabled("enabled-elsewhere", true),
    },
  },
  friendSkinRecords: [{ placedRemoteId: "placed" }],
  dismissedFriendSkins: { [dismissedKey("alice", "seven", "dismissed")]: true },
  favorites: ["favorite"],
  randomizerSkins: { randomized: true },
  keepOwnSkinHeroes: ["mina"],
};

const members = [
  friend("alice", "ask", {
    haze: "offered",
    seven: "dismissed",
    mina: "kept-hero",
  }),
  friend("bob", "ignore", { haze: "ignored" }),
];

const experimental = (squads: boolean) => ({
  "cloud-backup": false,
  "custom-maps": false,
  "mod-foundry": false,
  "performance-configs": false,
  plugins: false,
  squads,
});

describe("squad downloads", () => {
  it("removes only unanswered squad downloads no friend offers, or offers on a hero the user keeps, that the user never touched", () => {
    expect(
      unusedSquadDownloads({
        squadCount: 1,
        offers: squadOffers(members),
        library,
        accepted: new Set(["accepted"]),
      }).sort(),
    ).toEqual([
      "disabled-entry",
      "dismissed",
      "ignored",
      "kept-hero",
      "withdrawn",
    ]);
  });

  it("removes nothing while the account belongs to no squad", () => {
    expect(
      unusedSquadDownloads({
        squadCount: 0,
        offers: [],
        library,
        accepted: new Set(),
      }),
    ).toEqual([]);
  });

  it("queues a download only into the profile it was planned for, outside a launch and the game, for a mod not in the library", () => {
    const state = {
      activeProfileId: ACTIVE,
      isSwitching: false,
      bisectSession: null,
      hotSwapEnabled: false,
      experimentalFeatures: experimental(true),
      localMods: [{ remoteId: "placeholder" }],
    };
    expect(mayTouchProfile(state, ACTIVE, false)).toBe(true);
    expect(
      mayTouchProfile({ ...state, activeProfileId: OTHER }, ACTIVE, false),
    ).toBe(false);
    expect(
      mayTouchProfile({ ...state, isSwitching: true }, ACTIVE, false),
    ).toBe(false);
    expect(mayTouchProfile(state, ACTIVE, true)).toBe(false);
    expect(mayStartSquadDownload(state, ACTIVE, false, "new", false)).toBe(
      true,
    );
    expect(
      mayStartSquadDownload(
        { ...state, experimentalFeatures: experimental(false) },
        ACTIVE,
        false,
        "new",
        false,
      ),
    ).toBe(false);
    expect(
      mayStartSquadDownload(state, ACTIVE, false, "placeholder", false),
    ).toBe(false);
    expect(mayStartSquadDownload(state, ACTIVE, false, "new", true)).toBe(
      false,
    );
  });

  it("starts a download while the game runs only with the next-match option on, keeping the other guards", () => {
    const state = {
      activeProfileId: ACTIVE,
      isSwitching: false,
      bisectSession: null,
      hotSwapEnabled: true,
      experimentalFeatures: experimental(true),
      localMods: [{ remoteId: "placeholder" }],
    };
    expect(mayStartSquadDownload(state, ACTIVE, false, "new", true)).toBe(true);
    expect(
      mayStartSquadDownload(
        { ...state, hotSwapEnabled: false },
        ACTIVE,
        false,
        "new",
        true,
      ),
    ).toBe(false);
    expect(
      mayStartSquadDownload(
        { ...state, experimentalFeatures: experimental(false) },
        ACTIVE,
        false,
        "new",
        true,
      ),
    ).toBe(false);
    expect(mayStartSquadDownload(state, ACTIVE, true, "new", true)).toBe(false);
    expect(
      mayStartSquadDownload(
        { ...state, isSwitching: true },
        ACTIVE,
        false,
        "new",
        true,
      ),
    ).toBe(false);
    expect(mayStartSquadDownload(state, OTHER, false, "new", true)).toBe(false);
    expect(
      mayStartSquadDownload(state, ACTIVE, false, "placeholder", true),
    ).toBe(false);
  });
});

const record = () => {
  const calls: string[] = [];
  return {
    calls,
    control: async (remoteId: string) => {
      calls.push(remoteId);
    },
  };
};

const NEVER_FAILS = (remoteId: string) => {
  throw new Error(`unexpected failure for ${remoteId}`);
};

describe("holdSquadDownloads", () => {
  it("pauses only squad downloads still fetching, and resumes only those", async () => {
    const paused = record();
    await holdSquadDownloads(
      [
        squadDownload("fetching", ModStatus.Downloading),
        squadDownload("extracting", ModStatus.Extracting),
        squadDownload("user-paused", ModStatus.Paused),
        squadDownload("done", ModStatus.Downloaded),
        { remoteId: "own", status: ModStatus.Downloading },
      ],
      paused.control,
    );
    expect(paused.calls).toEqual(["fetching"]);

    const resumed = record();
    await releaseSquadDownloads(resumed.control, NEVER_FAILS);
    expect(resumed.calls).toEqual(["fetching"]);

    const again = record();
    await releaseSquadDownloads(again.control, NEVER_FAILS);
    expect(again.calls).toEqual([]);
  });

  it("also holds the friends' skins a launch left downloading, for that game only", async () => {
    leaveRunningForGame(["launch-skin"]);
    const launched = { remoteId: "launch-skin", status: ModStatus.Downloading };
    const paused = record();
    await holdSquadDownloads([launched], paused.control);
    expect(paused.calls).toEqual(["launch-skin"]);
    await releaseSquadDownloads(record().control, NEVER_FAILS);

    const later = record();
    await holdSquadDownloads([launched], later.control);
    expect(later.calls).toEqual([]);
  });

  it("does not resume a download it failed to pause", async () => {
    await holdSquadDownloads(
      [squadDownload("ended", ModStatus.Downloading)],
      async () => {
        throw new Error("not active");
      },
    );
    const resumed = record();
    await releaseSquadDownloads(resumed.control, NEVER_FAILS);
    expect(resumed.calls).toEqual([]);
  });

  it("reports a download that cannot resume, so it is not left paused", async () => {
    await holdSquadDownloads(
      [squadDownload("stuck", ModStatus.Downloading)],
      record().control,
    );
    const failed: string[] = [];
    await releaseSquadDownloads(
      async () => {
        throw new Error("gone");
      },
      (remoteId) => failed.push(remoteId),
    );
    expect(failed).toEqual(["stuck"]);
  });
});
