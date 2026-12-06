import { beforeEach, describe, expect, it, mock } from "bun:test";
import type { SetPickUsesInput, Squad } from "@deadlock-mods/shared";
import type { QueryKey } from "@tanstack/react-query";
import { placeholderModFromManifest } from "@/lib/store/utils/manifest-install-state";
import type { SyncLoginStatus } from "@/lib/sync/sync-schemas";
import { ModStatus } from "@/types/mods";
import type { SentPickUses } from "./pick-uses";

mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));
mock.module("@/hooks/use-install-with-collection", () => ({
  default: () => undefined,
}));
mock.module("@/lib/sync/use-sync-auth", () => ({
  subscribeSyncLoginResults: () => () => undefined,
  syncLoginStatusQuery: (origin: string) => ({
    queryKey: ["sync", "login-status", origin],
  }),
  useSyncLogout: () => undefined,
}));
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: Object.assign(() => undefined, {
    success: () => undefined,
    error: () => undefined,
    info: () => undefined,
    warning: () => undefined,
    dismiss: () => undefined,
  }),
}));

const ORIGIN = "https://sync.example";
const SELF = "76561198000000001";

let loginStatus: SyncLoginStatus;
let squadsState: { data: Squad[]; dataUpdatedAt: number } | undefined;
const invalidated: QueryKey[] = [];
const actualClient = await import("@/lib/client");
mock.module("@/lib/client", () => ({
  ...actualClient,
  queryClient: {
    fetchQuery: async () => loginStatus,
    getQueryState: () => squadsState,
    invalidateQueries: async ({ queryKey }: { queryKey: QueryKey }) => {
      invalidated.push(queryKey);
    },
  },
}));

const { reportPickUses } = await import("./use-report-pick-uses");
const { usePersistedStore } = await import("@/lib/store");

const squadUsedBy = (usedBy: string[], dataUpdatedAt: number) => {
  squadsState = {
    dataUpdatedAt,
    data: [
      {
        id: "squad-1",
        name: "Squad",
        ownerSteamId: SELF,
        expiresAt: null,
        createdAt: "2026-11-29T00:00:00.000Z",
        members: [
          {
            steamId: SELF,
            sharesSkins: true,
            joinedAt: "2026-11-29T00:00:00.000Z",
            loadout: null,
          },
        ],
        picks: [
          {
            remoteId: "1",
            note: null,
            addedBy: SELF,
            addedAt: "2026-11-29T00:00:00.000Z",
            usedBy,
          },
        ],
      },
    ],
  };
};

const sends: { squadId: string; input: SetPickUsesInput }[] = [];
const send = async (
  _origin: string,
  squadId: string,
  input: SetPickUsesInput,
) => {
  sends.push({ squadId, input });
  return null;
};

beforeEach(() => {
  sends.length = 0;
  invalidated.length = 0;
  loginStatus = { signedIn: true, steamId: SELF };
  const mod = {
    ...placeholderModFromManifest(
      "1",
      {
        enabled: true,
        shard: 0,
        currentVpks: ["pak01_dir.vpk"],
        disabledVpks: [],
        originalVpkNames: ["pak01_dir.vpk"],
      },
      ["pak01_dir.vpk"],
    ),
    status: ModStatus.Installed,
  };
  const { activeProfileId, profiles } = usePersistedStore.getState();
  const profile = profiles[activeProfileId];
  if (!profile) throw new Error("No active profile");
  usePersistedStore.setState({
    syncServerUrl: ORIGIN,
    shareSkins: true,
    localMods: [mod],
    profiles: { ...profiles, [activeProfileId]: { ...profile, mods: [mod] } },
  });
  usePersistedStore.getState().setModEnabledInCurrentProfile("1", true);
});

describe("reportPickUses", () => {
  it("reports an enabled pick once, then trusts the refetched squads that list it", async () => {
    const sent = new Map<string, SentPickUses>();
    squadUsedBy([], 0);
    await reportPickUses(ORIGIN, sent, send);
    expect(sends).toEqual([
      { squadId: "squad-1", input: { enabledRemoteIds: ["1"] } },
    ]);
    expect(invalidated).toEqual([["sync", "squads", ORIGIN]]);

    squadUsedBy([SELF], Date.now() + 1000);
    await reportPickUses(ORIGIN, sent, send);
    expect(sends).toHaveLength(1);
    expect(invalidated).toHaveLength(1);
  });

  it("sends nothing while signed out", async () => {
    loginStatus = { signedIn: false, steamId: null };
    squadUsedBy([], 0);
    await reportPickUses(ORIGIN, new Map(), send);
    expect(sends).toEqual([]);
  });
});
