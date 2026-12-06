import { describe, expect, it, mock } from "bun:test";
import { setImmediate } from "node:timers/promises";
import type { LoadoutMod } from "@deadlock-mods/shared";
import { type ModDownloadItem, ModStatus } from "@/types/mods";
import { createProfileId } from "@/types/profiles";
import type { SquadMemberState } from "./reconcile.types";

const noop = () => undefined;
const logger = {
  withMetadata() {
    return this;
  },
  withError() {
    return this;
  },
  warn: noop,
  info: noop,
};
mock.module("@/lib/logger", () => ({ createLogger: () => logger }));

const {
  downloadMissingSkins,
  groupByMember,
  launchMissingAction,
  offeredAtLaunch,
  resolveMissingSkins,
  skinsAwaitingDownload,
} = await import("./launch-missing-skins");
const { planReconciliation } = await import("./reconcile");
const { squadOffers } = await import("./offers");

type MissingSkin = {
  memberId: string;
  memberName: string;
  mod: LoadoutMod;
  listed: { name: string };
};
type Resolved = MissingSkin & {
  files: ModDownloadItem[];
  allFiles: ModDownloadItem[];
};

const file = (name: string, size = 1): ModDownloadItem => ({
  name,
  url: `https://files.example/${name}`,
  size,
  createdAt: null,
  updatedAt: null,
  md5Checksum: null,
});

const missing = (
  memberName: string,
  remoteId: string,
  modName: string,
  selectedFiles?: string[],
  memberId = memberName.toLowerCase(),
): MissingSkin => ({
  memberId,
  memberName,
  mod: { remoteId, submissionType: "mod", selectedFiles },
  listed: { name: modName },
});

const resolved = (skin: MissingSkin, files: ModDownloadItem[]): Resolved => ({
  ...skin,
  files,
  allFiles: files,
});

const published = (
  heroes: Record<string, string>,
): SquadMemberState["published"] => ({
  revision: 1,
  loadout: {
    version: "1",
    heroes: Object.entries(heroes).map(([heroKey, remoteId]) => ({
      heroKey,
      mods: [{ remoteId, submissionType: "mod" }],
    })),
  },
});

const notDownloaded = {
  inCatalog: true,
  skinForHero: true,
  nsfw: false,
  policyBlocked: false,
  installed: false,
  downloaded: false,
};

describe("launch missing skins", () => {
  it("lists only skins an auto friend would put on, never an ask friend's, one over the user's own skin or one on a hero the user keeps", () => {
    const members: SquadMemberState[] = [
      {
        memberId: "alice",
        mode: "auto",
        online: true,
        published: published({ haze: "1" }),
      },
      {
        memberId: "bob",
        mode: "ask",
        online: true,
        published: published({ wraith: "2" }),
      },
      {
        memberId: "carol",
        mode: "auto",
        online: true,
        published: published({ mina: "3" }),
      },
      {
        memberId: "dave",
        mode: "auto",
        online: true,
        published: published({ vindicta: "4" }),
      },
      {
        memberId: "erin",
        mode: "auto",
        online: true,
        published: published({ yamato: "5" }),
      },
    ];
    const plan = planReconciliation({
      profileId: createProfileId("profile-a"),
      members,
      offers: squadOffers(members),
      activeSkins: new Map([["mina", ["own"]]]),
      records: [],
      verdicts: new Map([
        ["1", notDownloaded],
        ["2", notDownloaded],
        ["3", notDownloaded],
        ["4", notDownloaded],
        ["5", notDownloaded],
      ]),
      allowNsfw: false,
      gameRunning: false,
      launching: true,
      keepOwnSkinHeroes: new Set(["yamato"]),
      dismissed: new Set(["dave:vindicta:4"]),
      accepted: new Map(),
      downloadAhead: new Set(),
    });

    expect(skinsAwaitingDownload(plan)).toEqual([
      {
        memberId: "alice",
        heroKey: "haze",
        mod: { remoteId: "1", submissionType: "mod" },
      },
    ]);
  });

  it("prompts only when something is missing and the user has not chosen to skip", () => {
    expect(launchMissingAction(0, "ask")).toBe("launch");
    expect(launchMissingAction(2, "skip")).toBe("launch");
    expect(launchMissingAction(2, "ask")).toBe("ask");
    expect(launchMissingAction(1, "download")).toBe("download");
  });

  it("keeps the friend's files and drops a skin that needs a choice or cannot be listed", async () => {
    const needsFileChoice = mock(noop);
    const filesFound = mock((_remoteId: string) => undefined);
    const files = new Map([
      ["1", [file("haze.zip", 10), file("haze_alt.zip", 20)]],
      ["2", [file("mono.zip", 30)]],
      ["3", [file("a.zip"), file("b.zip")]],
      ["5", [file("wraith.zip", 5)]],
    ]);
    const { skins, unlisted } = await resolveMissingSkins(
      [
        missing("Alice", "1", "Haze", ["haze_alt.zip"]),
        missing("Alice", "2", "Monochrome Haze"),
        missing("Bob", "3", "Vindicta"),
        missing("Bob", "4", "Gone"),
        missing("Alice", "5", "Wraith", undefined, "another-alice"),
      ],
      {
        fetchDownloads: async (remoteId) => {
          const listedFiles = files.get(remoteId);
          if (!listedFiles) throw new Error("not listed");
          return listedFiles;
        },
        needsFileChoice,
        filesFound,
        timeoutMs: 1000,
      },
    );

    expect(skins.map((skin) => skin.files.map((f) => f.name))).toEqual([
      ["haze_alt.zip"],
      ["mono.zip"],
      ["wraith.zip"],
    ]);
    expect(needsFileChoice).toHaveBeenCalledWith("3", "Vindicta", undefined);
    expect(filesFound.mock.calls.map(([remoteId]) => remoteId)).toEqual([
      "1",
      "2",
      "5",
    ]);
    expect(unlisted).toBe(1);
    expect(groupByMember(skins)).toEqual([
      {
        memberId: "alice",
        memberName: "Alice",
        modNames: ["Haze", "Monochrome Haze"],
        bytes: 50,
      },
      {
        memberId: "another-alice",
        memberName: "Alice",
        modNames: ["Wraith"],
        bytes: 5,
      },
    ]);
  });

  it("waits for every download, then reports the ones that failed or never finished", async () => {
    const statuses = new Map<string, ModStatus>();
    const listeners = new Set<() => void>();
    const notify = () => {
      for (const listener of listeners) listener();
    };
    const change = (remoteId: string, status: ModStatus) => {
      statuses.set(remoteId, status);
      notify();
    };
    const progress: Array<[number, number]> = [];
    const cancel = mock(async (_remoteId: string) => undefined);
    const deps = (deadline: AbortSignal, cancelled = () => false) => ({
      queue: (skin: Resolved) => {
        statuses.set(skin.mod.remoteId, ModStatus.Downloading);
      },
      cancel,
      statusOf: (remoteId: string) => statuses.get(remoteId),
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      cancelled,
      // Like the launch progress store, reporting notifies every subscriber.
      onProgress: (done: number, total: number) => {
        progress.push([done, total]);
        notify();
      },
      deadline,
    });
    const skins = [
      resolved(missing("Alice", "1", "Haze"), [file("haze.zip")]),
      resolved(missing("Alice", "2", "Mono"), [file("mono.zip")]),
    ];

    const settled = downloadMissingSkins(
      skins,
      deps(new AbortController().signal),
    );
    change("1", ModStatus.Downloaded);
    change("2", ModStatus.FailedToDownload);
    expect(await settled).toEqual({
      downloaded: 1,
      missed: 1,
      cancelled: false,
    });
    expect(progress).toEqual([
      [0, 2],
      [1, 2],
    ]);
    expect(listeners.size).toBe(0);

    // Past the deadline, or launching without them, the downloads go on for the next launch.
    const deadline = new AbortController();
    const timedOut = downloadMissingSkins(skins, deps(deadline.signal));
    change("1", ModStatus.Downloaded);
    deadline.abort();
    expect(await timedOut).toEqual({
      downloaded: 1,
      missed: 1,
      cancelled: false,
    });
    expect(cancel).not.toHaveBeenCalled();
    expect(statuses.get("2")).toBe(ModStatus.Downloading);

    let cancelled = false;
    const stopped = downloadMissingSkins(
      skins,
      deps(new AbortController().signal, () => cancelled),
    );
    cancelled = true;
    for (const listener of listeners) listener();
    expect((await stopped).cancelled).toBe(true);
    expect(listeners.size).toBe(0);
  });

  it("offers and downloads again a skin whose download was cancelled, and waits for it", async () => {
    const statuses = new Map<string, ModStatus>([
      ["cancelled", ModStatus.FailedToDownload],
      ["ready", ModStatus.Downloaded],
    ]);
    const listeners = new Set<() => void>();
    const queued: string[] = [];
    const skins = ["cancelled", "ready"].map((id) =>
      resolved(missing("Alice", id, id), [file(`${id}.zip`)]),
    );

    expect(offeredAtLaunch(statuses.get("cancelled"))).toBe(true);
    const outcome = downloadMissingSkins(skins, {
      queue: ({ mod }) => {
        queued.push(mod.remoteId);
        statuses.set(mod.remoteId, ModStatus.Downloading);
      },
      cancel: async () => undefined,
      statusOf: (remoteId) => statuses.get(remoteId),
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      cancelled: () => false,
      onProgress: noop,
      deadline: new AbortController().signal,
    });
    expect(
      await Promise.race([outcome, setImmediate().then(() => "waiting")]),
    ).toBe("waiting");
    statuses.set("cancelled", ModStatus.Downloaded);
    for (const listener of listeners) listener();

    expect(await outcome).toEqual({
      downloaded: 2,
      missed: 0,
      cancelled: false,
    });
    expect(queued).toEqual(["cancelled"]);
  });

  it("leaves a paused download for later instead of waiting for it", async () => {
    const outcome = downloadMissingSkins(
      [resolved(missing("Alice", "1", "Haze"), [file("haze.zip")])],
      {
        queue: noop,
        cancel: async () => undefined,
        statusOf: () => ModStatus.Paused,
        subscribe: () => noop,
        cancelled: () => false,
        onProgress: noop,
        deadline: new AbortController().signal,
      },
    );

    expect(
      await Promise.race([outcome, setImmediate().then(() => null)]),
    ).toEqual({ downloaded: 0, missed: 1, cancelled: false });
  });

  it("on cancel stops only the downloads it started that are still running", async () => {
    const statuses = new Map<string, ModStatus>([
      ["already", ModStatus.Downloading],
    ]);
    const listeners = new Set<() => void>();
    const cancel = mock(async (_remoteId: string) => undefined);
    let cancelled = false;
    const skins = ["started", "paused", "finished", "already"].map((id) =>
      resolved(missing("Alice", id, id), [file(`${id}.zip`)]),
    );

    const outcome = downloadMissingSkins(skins, {
      queue: (skin) => {
        statuses.set(skin.mod.remoteId, ModStatus.Downloading);
      },
      cancel,
      statusOf: (remoteId) => statuses.get(remoteId),
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      cancelled: () => cancelled,
      onProgress: noop,
      deadline: new AbortController().signal,
    });
    statuses.set("paused", ModStatus.Paused);
    statuses.set("finished", ModStatus.Downloaded);
    cancelled = true;
    for (const listener of listeners) listener();

    expect((await outcome).cancelled).toBe(true);
    expect(cancel.mock.calls.map(([remoteId]) => remoteId).sort()).toEqual([
      "paused",
      "started",
    ]);
  });
});
