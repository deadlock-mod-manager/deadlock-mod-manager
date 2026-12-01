import { beforeEach, describe, expect, it, mock } from "bun:test";
import { createProfileId } from "@/types/profiles";

const swapCalls: string[] = [];
const loginChecks: string[] = [];
let squadsOn = true;

const swap = {
  uninstallMod: async () => {
    swapCalls.push("uninstall");
    return true;
  },
  installMod: async () => {
    swapCalls.push("install");
    return true;
  },
};

mock.module("@/lib/store", () => ({
  usePersistedStore: {
    getState: () => ({
      bisectSession: null,
      isSwitching: false,
      syncServerUrl: "https://sync.example",
      experimentalFeatures: { squads: squadsOn },
      friendSkinRecords: [],
      profiles: {},
      localMods: [],
    }),
  },
}));
mock.module("@/lib/store/storage", () => ({
  storageReady: async () => ({ ok: true }),
  confirmPendingWrites: async () => {},
}));
mock.module("@/lib/tauri-commands", () => ({
  isGameRunning: async () => false,
  getProfileVpkSnapshot: async () => ({ manifest: undefined }),
}));
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: { warning: () => {}, dismiss: () => {} },
}));
mock.module("@/lib/i18n", () => ({ default: { t: (key: string) => key } }));
mock.module("@/hooks/use-download", () => ({ queueModDownload: () => {} }));
mock.module("@/lib/sync/sync-client", () => ({
  selfHostedSquadsBackend: {
    loginStatus: async (origin: string) => {
      loginChecks.push(origin);
      return { signedIn: false, steamId: null };
    },
  },
  syncLoginStatusKey: (origin: string) => ["sync-login", origin],
}));
mock.module("./squads-api", () => ({ listSquads: async () => [] }));
mock.module("./use-squads", () => ({
  SQUADS_POLL_INTERVAL_MS: 60_000,
  squadsKey: (origin: string) => ["squads", origin],
}));
mock.module("@/hooks/use-unattended-mod-swap", () => ({
  dependentsOf: () => [],
  silentFileTreeOrDisabled: async () => null,
}));

const { receptionCycle, squadDownloadOptions } =
  await import("./reception-cycle");
const { useSquadProposals } = await import("./reception");

const proposal = {
  key: "friend:Haze:42",
  profileId: createProfileId("default"),
  memberId: "friend",
  memberName: "Friend",
  heroKey: "Haze",
  remoteId: "42",
  modName: "Skin",
  replacesOwnSkin: false,
};

describe("receptionCycle", () => {
  beforeEach(() => {
    swapCalls.length = 0;
    loginChecks.length = 0;
    squadsOn = true;
    useSquadProposals.getState().setProposals([proposal]);
  });

  it("asks the server nothing and drops its questions while the Squads switch is off", async () => {
    squadsOn = false;

    await receptionCycle("poll", undefined, swap);

    expect(loginChecks).toEqual([]);
    expect(useSquadProposals.getState().proposals).toEqual([]);
    expect(swapCalls).toEqual([]);
  });

  it("puts nothing on and keeps no question once the server says the user is signed out", async () => {
    await receptionCycle("poll", undefined, swap);

    expect(loginChecks).toEqual(["https://sync.example"]);
    expect(useSquadProposals.getState().proposals).toEqual([]);
    expect(swapCalls).toEqual([]);
  });

  it("marks a friend's skin download so an offer nobody accepts can be taken back out", () => {
    expect(squadDownloadOptions([], "profile")).toMatchObject({
      forSquad: true,
      profileFolder: "profile",
    });
  });
});
