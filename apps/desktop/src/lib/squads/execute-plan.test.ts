import { describe, expect, it } from "bun:test";
import { createProfileId, type ProfileId } from "@/types/profiles";
import {
  type ExecutionResult,
  type ExecutorPort,
  executePlan,
} from "./execute-plan";
import { squadOffers } from "./offers";
import { type ProvenanceRecord, sameRecord } from "./provenance";
import {
  dismissedKey,
  friendSkinId,
  parseDismissedKey,
  planReconciliation,
} from "./reconcile";
import type {
  MemberMode,
  ModVerdict,
  ReconciliationInput,
  SquadMemberState,
} from "./reconcile.types";

const A = createProfileId("profile-a");
const B = createProfileId("profile-b");

const HERO_OF = new Map([
  ["mine", "haze"],
  ["h1", "haze"],
  ["mine-v", "vindicta"],
  ["v1", "vindicta"],
  ["s1", "seven"],
  ["b-mine", "haze"],
]);

const OWN_SKINS = ["mine", "mine-v"];

const member = (
  memberId: string,
  mode: MemberMode,
  heroes: Record<string, string[]>,
): SquadMemberState => ({
  memberId,
  mode,
  online: true,
  published: {
    revision: 1,
    loadout: {
      version: "1",
      heroes: Object.entries(heroes).map(([heroKey, ids]) => ({
        heroKey,
        mods: ids.map((remoteId) => ({ remoteId, submissionType: "mod" })),
      })),
    },
  },
});

const record = (
  profileId: ProfileId,
  heroKey: string,
  memberId: string,
  placedRemoteId: string,
  displacedRemoteIds: string[] = [],
  pending = false,
): ProvenanceRecord => ({
  profileId,
  heroKey,
  memberId,
  placedRemoteId,
  displacedRemoteIds,
  state: pending ? "pending" : "settled",
});

type World = {
  profileId: ProfileId;
  installed: Record<string, Set<string>>;
  downloaded: Set<string>;
  memory: ProvenanceRecord[];
  disk: ProvenanceRecord[];
  dismissed: Set<string>;
  failed: Set<string>;
  /** Answers as `propose:` or `propose-own:` plus the skin's `dismissedKey`, the latter covering the own skin coming off. */
  accepted: Set<string>;
  gameRunning: boolean;
  log: string[];
  /** The user's own skins in profile A: always installed or displaced on a saved record. */
  protectedSkins: string[];
};

type Crash = { disk: ProvenanceRecord[]; installed: Record<string, string[]> };

class CrashError extends Error {}

const world = (overrides: Partial<World> = {}): World => {
  const w: World = {
    profileId: A,
    installed: { [A]: new Set(), [B]: new Set() },
    downloaded: new Set(HERO_OF.keys()),
    memory: [],
    disk: [],
    dismissed: new Set(),
    failed: new Set(),
    accepted: new Set(),
    gameRunning: false,
    log: [],
    protectedSkins: [],
    ...overrides,
  };
  w.protectedSkins =
    overrides.protectedSkins ??
    OWN_SKINS.filter(
      (skin) =>
        w.installed[A].has(skin) ||
        w.disk.some((r) => r.displacedRemoteIds.includes(skin)),
    );
  return w;
};

const here = (w: World) => w.installed[w.profileId];

const answersOf = (w: World): Map<string, boolean> =>
  new Map(
    [...w.accepted].flatMap((key) => {
      const own = key.startsWith("propose-own:");
      const skin = parseDismissedKey(key.slice(key.indexOf(":") + 1));
      return skin
        ? [
            [
              friendSkinId(
                w.profileId,
                skin.memberId,
                skin.heroKey,
                skin.remoteId,
              ),
              own,
            ],
          ]
        : [];
    }),
  );

const inputOf = (
  w: World,
  members: SquadMemberState[],
  downloadAhead: (memberId: string) => boolean = () => false,
): ReconciliationInput => {
  const activeSkins = new Map<string, string[]>();
  for (const id of here(w)) {
    const hero = HERO_OF.get(id) ?? "";
    activeSkins.set(hero, [...(activeSkins.get(hero) ?? []), id]);
  }
  const verdicts = new Map<string, ModVerdict>(
    [...HERO_OF.keys()].map((id) => [
      id,
      {
        inCatalog: true,
        skinForHero: true,
        nsfw: false,
        policyBlocked: false,
        installed: here(w).has(id),
        downloaded: w.downloaded.has(id),
      },
    ]),
  );
  return {
    profileId: w.profileId,
    members,
    offers: squadOffers(members),
    activeSkins,
    records: w.memory,
    verdicts,
    allowNsfw: false,
    gameRunning: w.gameRunning,
    launching: false,
    keepOwnSkinHeroes: new Set(),
    dismissed: new Set([...w.dismissed, ...w.failed]),
    accepted: answersOf(w),
    downloadAhead: new Set(
      members
        .map((m) => m.memberId)
        .filter((memberId) => downloadAhead(memberId)),
    ),
  };
};

/** Fails when an own skin is off without a saved record that can put it back. */
const assertOwnSkinsRecoverable = (w: World) => {
  for (const skin of w.protectedSkins) {
    const saved = w.disk.some(
      (r) =>
        r.profileId === A &&
        r.heroKey === HERO_OF.get(skin) &&
        r.displacedRemoteIds.includes(skin),
    );
    if (!w.installed[A].has(skin) && !saved) {
      throw new Error(`${skin} is off with no saved record`);
    }
  }
};

const pending = (r: ProvenanceRecord) =>
  r.state === "settled" ? "settled" : "pending";

type FakeOptions = {
  crashAtStep?: number;
  onCrash?: (crash: Crash) => void;
  failInstallOf?: string;
  persistFails?: boolean;
  stopped?: boolean;
  downloads?: boolean;
  downloadAhead?: (memberId: string) => boolean;
  neverReady?: string;
  stuckOff?: string[];
};

const fakeDeps = (w: World, options: FakeOptions = {}): ExecutorPort => {
  let step = 0;
  const sideEffect = (label: string) => {
    assertOwnSkinsRecoverable(w);
    if (options.crashAtStep === step++) {
      options.onCrash?.({
        disk: structuredClone(w.disk),
        installed: Object.fromEntries(
          Object.entries(w.installed).map(([p, ids]) => [p, [...ids]]),
        ),
      });
      throw new CrashError(label);
    }
    w.log.push(label);
  };
  return {
    stopped: () => options.stopped ?? false,
    canChangeFiles: async () => !w.gameRunning,
    isInstalled: (id) => here(w).has(id),
    readiness: async (id) => {
      if (options.neverReady === id) return "never";
      return here(w).has(id) || w.downloaded.has(id) ? "ready" : "notYet";
    },
    uninstall: async (id) => {
      sideEffect(`uninstall ${id}`);
      here(w).delete(id);
      return true;
    },
    install: async (id) => {
      sideEffect(`install ${id}`);
      if (w.gameRunning || options.failInstallOf === id) return false;
      here(w).add(id);
      return true;
    },
    fileUnit: (unit) => unit(),
    download:
      options.downloads === false
        ? null
        : async (mod) => {
            w.log.push(`download ${mod.remoteId}`);
            w.downloaded.add(mod.remoteId);
          },
    saveRecord: (r) => {
      w.memory = [...w.memory.filter((m) => !sameRecord(m, r)), r];
      w.log.push(`save ${r.placedRemoteId} ${pending(r)}`);
    },
    dropRecord: (r) => {
      w.memory = w.memory.filter((m) => !sameRecord(m, r));
      w.log.push(`drop ${r.placedRemoteId}`);
    },
    persist: async () => {
      sideEffect("persist");
      if (options.persistFails) return false;
      w.disk = structuredClone(w.memory);
      return true;
    },
  };
};

/** Applies the events the way the reception cycle does. */
const report = (w: World, result: ExecutionResult, options: FakeOptions) => {
  for (const event of result.events) {
    switch (event.kind) {
      case "released": {
        const { memberId, heroKey, placedRemoteId } = event.record;
        w.memory = w.memory.filter((m) => !sameRecord(m, event.record));
        w.dismissed.add(dismissedKey(memberId, heroKey, placedRemoteId));
        break;
      }
      case "restoring": {
        const { memberId, heroKey, placedRemoteId } = event.record;
        const skin = dismissedKey(memberId, heroKey, placedRemoteId);
        w.accepted.delete(`propose:${skin}`);
        w.accepted.delete(`propose-own:${skin}`);
        break;
      }
      case "failed": {
        const { record: r, mod } = event.install;
        w.failed.add(dismissedKey(r.memberId, r.heroKey, mod.remoteId));
        break;
      }
      case "ownSkinStuckOff":
        options.stuckOff?.push(event.remoteId);
        break;
      case "placed":
      case "restored":
        break;
    }
  }
  return result;
};

const cycle = async (
  w: World,
  members: SquadMemberState[],
  options: FakeOptions = {},
): Promise<ExecutionResult> =>
  report(
    w,
    await executePlan(
      planReconciliation(inputOf(w, members, options.downloadAhead)),
      fakeDeps(w, options),
    ),
    options,
  );

/** Plans and executes until nothing is left to change, like the reception loop. */
const converge = async (w: World, members: SquadMemberState[]) => {
  for (let pass = 0; pass < 5; pass++) {
    const plan = planReconciliation(inputOf(w, members));
    const pendingWork = plan.some(
      (action) =>
        action.kind === "install" ||
        action.kind === "restore" ||
        action.kind === "download" ||
        action.kind === "release",
    );
    if (!pendingWork) return;
    report(w, await executePlan(plan, fakeDeps(w)), {});
  }
  throw new Error("Reception did not converge");
};

const ACCEPT_H1 = "propose-own:alice:haze:h1";
const alice = member("alice", "ask", { haze: ["h1"] });

describe("executePlan", () => {
  it("saves the record to disk before the swap and settles it after", async () => {
    const w = world({
      installed: { [A]: new Set(["mine"]), [B]: new Set() },
      accepted: new Set([ACCEPT_H1]),
    });

    await cycle(w, [alice]);

    expect(w.log).toEqual([
      "save h1 pending",
      "persist",
      "uninstall mine",
      "install h1",
      "save h1 settled",
    ]);
    expect(w.memory).toEqual([record(A, "haze", "alice", "h1", ["mine"])]);
  });

  it("changes no file when the record cannot be saved", async () => {
    const w = world({
      installed: { [A]: new Set(["mine"]), [B]: new Set() },
      accepted: new Set([ACCEPT_H1]),
    });

    const result = await cycle(w, [alice], { persistFails: true });

    expect(result.halted).toBe(true);
    expect(w.log).toEqual(["save h1 pending", "persist"]);
    expect([...here(w)]).toEqual(["mine"]);
  });

  it("downloads while the game runs and swaps once it is closed", async () => {
    const carol = member("carol", "auto", { seven: ["s1"] });
    const w = world({ downloaded: new Set(), gameRunning: true });

    await cycle(w, [carol]);
    expect(w.log).toEqual(["download s1"]);
    // Landed mid-game: planned again, it still waits for the close.
    await cycle(w, [carol]);
    expect(w.log).toEqual(["download s1"]);
    expect([...here(w)]).toEqual([]);

    w.gameRunning = false;
    await cycle(w, [carol]);
    expect([...here(w)]).toEqual(["s1"]);
  });

  it("starts no swap and no download past the launch deadline", async () => {
    const w = world({
      installed: { [A]: new Set(["mine"]), [B]: new Set() },
      downloaded: new Set(["mine"]),
      accepted: new Set([ACCEPT_H1]),
    });

    const result = await cycle(
      w,
      [alice, member("carol", "auto", { seven: ["s1"] })],
      {
        stopped: true,
        downloads: false,
      },
    );

    expect(result.halted).toBe(true);
    expect(w.log).toEqual([]);
  });

  it("puts the user's skin back when the friend skin fails to go on, and leaves it off after", async () => {
    const w = world({
      installed: { [A]: new Set(["mine"]), [B]: new Set() },
      accepted: new Set([ACCEPT_H1]),
    });

    const result = await cycle(w, [alice], { failInstallOf: "h1" });

    expect(result.failed).toBe(true);
    expect([...here(w)]).toEqual(["mine"]);
    expect(w.memory).toEqual([]);
    await converge(w, [alice]);
    expect([...here(w)]).toEqual(["mine"]);
  });

  it("leaves the swap pending when the game starts midway, and finishes it after", async () => {
    const w = world({
      installed: { [A]: new Set(["mine"]), [B]: new Set() },
      accepted: new Set([ACCEPT_H1]),
    });
    const deps = fakeDeps(w);
    const uninstall = deps.uninstall;
    deps.uninstall = async (id) => {
      const done = await uninstall(id);
      w.gameRunning = true;
      return done;
    };

    const result = await executePlan(
      planReconciliation(inputOf(w, [alice])),
      deps,
    );

    expect(result.halted).toBe(true);
    expect(w.failed.size).toBe(0);
    expect(w.disk).toEqual([record(A, "haze", "alice", "h1", ["mine"], true)]);

    w.gameRunning = false;
    w.accepted.clear();
    await converge(w, [alice]);
    expect([...here(w)]).toEqual(["h1"]);
  });

  it("puts the user's skin back instead of the friend's when the game starts between the two steps", async () => {
    const w = world({
      installed: { [A]: new Set(["mine"]), [B]: new Set() },
      accepted: new Set([ACCEPT_H1]),
    });
    const deps = fakeDeps(w);
    const uninstall = deps.uninstall;
    deps.uninstall = async (id) => {
      const done = await uninstall(id);
      w.gameRunning = true;
      return done;
    };
    // The game guard is off, so installs still go through while it runs.
    deps.install = async (id) => {
      w.log.push(`install ${id}`);
      here(w).add(id);
      return true;
    };

    const result = await executePlan(
      planReconciliation(inputOf(w, [alice])),
      deps,
    );

    expect(result.halted).toBe(true);
    expect(w.failed.size).toBe(0);
    expect([...here(w)]).toEqual(["mine"]);
    expect(w.log).not.toContain("install h1");
    expect(w.memory).toEqual([]);

    w.gameRunning = false;
    await converge(w, [alice]);
    expect([...here(w)]).toEqual(["h1"]);
  });

  it("asks again before taking the user's skin off once the friend stopped sharing and shares again", async () => {
    const w = world({
      installed: { [A]: new Set(["mine"]), [B]: new Set() },
      accepted: new Set([ACCEPT_H1]),
    });
    await converge(w, [alice]);
    expect([...here(w)]).toEqual(["h1"]);

    await converge(w, [{ ...alice, published: null }]);
    expect([...here(w)]).toEqual(["mine"]);

    await converge(w, [alice]);
    expect([...here(w)]).toEqual(["mine"]);
    expect(
      planReconciliation(inputOf(w, [alice])).map((action) => action.kind),
    ).toEqual(["propose"]);
  });

  it("settles a pending swap whose friend skin is already on, even when blocked after the save", async () => {
    const pendingSwap = record(A, "haze", "alice", "h1", ["mine"], true);
    const w = world({
      installed: { [A]: new Set(["h1"]), [B]: new Set() },
      memory: [pendingSwap],
      disk: [pendingSwap],
    });
    const deps = fakeDeps(w);
    let checks = 0;
    deps.canChangeFiles = async () => ++checks <= 2;

    await executePlan(planReconciliation(inputOf(w, [alice])), deps);

    expect([...here(w)]).toEqual(["h1"]);
    expect(w.log).not.toContain("install mine");
    expect(w.memory).toEqual([record(A, "haze", "alice", "h1", ["mine"])]);
  });

  it("changes no file when the launch deadline passes during the record save", async () => {
    const w = world({
      installed: { [A]: new Set(["mine"]), [B]: new Set() },
      accepted: new Set([ACCEPT_H1]),
    });
    let stopped = false;
    const deps = fakeDeps(w);
    const persist = deps.persist;
    deps.persist = () => {
      stopped = true;
      return persist();
    };
    deps.stopped = () => stopped;

    const result = await executePlan(
      planReconciliation(inputOf(w, [alice])),
      deps,
    );

    expect(result.halted).toBe(true);
    expect(w.log).toEqual(["save h1 pending", "persist"]);
    expect([...here(w)]).toEqual(["mine"]);
  });

  it("finishes a swap whose files began changing before the launch deadline", async () => {
    const w = world({
      installed: { [A]: new Set(["mine"]), [B]: new Set() },
      accepted: new Set([ACCEPT_H1]),
    });
    let stopped = false;
    const deps = fakeDeps(w);
    const uninstall = deps.uninstall;
    deps.uninstall = async (id) => {
      const done = await uninstall(id);
      stopped = true;
      return done;
    };
    deps.stopped = () => stopped;

    await executePlan(planReconciliation(inputOf(w, [alice])), deps);

    expect([...here(w)]).toEqual(["h1"]);
    expect(w.memory).toEqual([record(A, "haze", "alice", "h1", ["mine"])]);
  });

  it("keeps the record while the user's skin cannot go back on, and puts it back once it can", async () => {
    const w = world({
      installed: { [A]: new Set(["mine"]), [B]: new Set() },
      accepted: new Set([ACCEPT_H1]),
    });
    const stuckOff: string[] = [];

    const result = await cycle(w, [alice], {
      failInstallOf: "h1",
      neverReady: "mine",
      stuckOff,
    });

    expect(result.failed).toBe(true);
    expect([...here(w)]).toEqual([]);
    expect(stuckOff).toEqual(["mine"]);
    expect(w.disk).toEqual([record(A, "haze", "alice", "h1", ["mine"], true)]);

    await converge(w, [alice]);
    expect([...here(w)]).toEqual(["mine"]);
    expect(w.memory).toEqual([]);
  });

  it("counts a friend skin the user took off as dismissed", async () => {
    const w = world({
      installed: { [A]: new Set(), [B]: new Set() },
      memory: [record(A, "seven", "carol", "s1")],
    });
    const carol = member("carol", "auto", { seven: ["s1"] });

    await cycle(w, [carol]);

    expect(w.memory).toEqual([]);
    expect(w.dismissed).toEqual(
      new Set([dismissedKey("carol", "seven", "s1")]),
    );
    await converge(w, [carol]);
    expect([...here(w)]).toEqual([]);
  });

  it("keeps each profile's records through a profile switch and back", async () => {
    const carol = member("carol", "auto", { seven: ["s1"] });
    const w = world({
      installed: { [A]: new Set(["mine"]), [B]: new Set(["b-mine"]) },
      accepted: new Set([ACCEPT_H1]),
    });

    await converge(w, [alice, carol]);
    const profileA = structuredClone(w.memory);
    expect(profileA).toEqual([
      record(A, "haze", "alice", "h1", ["mine"]),
      record(A, "seven", "carol", "s1"),
    ]);

    // An answer to a proposal holds for the profile it was given in.
    w.accepted.clear();
    w.profileId = B;
    await converge(w, [alice, carol]);
    expect([...w.installed[B]].sort()).toEqual(["b-mine", "s1"]);
    expect(w.memory.filter((r) => r.profileId === A)).toEqual(profileA);
    expect(w.memory.filter((r) => r.profileId === B)).toEqual([
      record(B, "seven", "carol", "s1"),
    ]);

    w.profileId = A;
    expect(planReconciliation(inputOf(w, [alice, carol]))).toEqual([]);
    expect([...w.installed[A]].sort()).toEqual(["h1", "s1"]);
  });

  describe("crash recovery", () => {
    const members = [
      member("alice", "ask", { haze: ["h1"] }),
      member("carol", "auto", { seven: ["s1"] }),
    ];
    const start = (): World => {
      const placed = record(A, "vindicta", "bob", "v1", ["mine-v"]);
      return world({
        installed: { [A]: new Set(["mine", "v1"]), [B]: new Set() },
        downloaded: new Set(["mine", "mine-v", "v1", "h1"]),
        memory: [placed],
        disk: [placed],
        accepted: new Set([ACCEPT_H1]),
      });
    };
    const settledEnd = [
      record(A, "haze", "alice", "h1", ["mine"]),
      record(A, "seven", "carol", "s1"),
    ];

    it("converges without a crash", async () => {
      const w = start();
      await converge(w, members);
      expect([...here(w)].sort()).toEqual(["h1", "mine-v", "s1"]);
      expect(w.memory).toEqual(settledEnd);
    });

    // Steps of the first cycle: restore (persist, uninstall, install), the
    // accepted swap (persist, uninstall, install), the bare hero (persist, install).
    it.each(Array.from({ length: 8 }, (_, step) => step))(
      "repairs a crash before side effect %d by planning again from disk",
      async (step) => {
        const w = start();
        let crash: Crash | undefined;
        await expect(
          cycle(w, members, {
            crashAtStep: step,
            onCrash: (state) => {
              crash = state;
            },
          }),
        ).rejects.toBeInstanceOf(CrashError);
        if (!crash) throw new Error("The cycle did not crash");

        // A restart: the session is gone, only disk and the game files remain.
        // The user accepts the proposal again if it was still unanswered.
        const restarted = world({
          installed: {
            [A]: new Set(crash.installed[A]),
            [B]: new Set(crash.installed[B]),
          },
          downloaded: new Set(w.downloaded),
          memory: crash.disk,
          disk: crash.disk,
          accepted: new Set([ACCEPT_H1]),
          protectedSkins: OWN_SKINS,
        });
        await converge(restarted, members);

        expect([...here(restarted)].sort()).toEqual(["h1", "mine-v", "s1"]);
        expect(
          [...restarted.memory].sort((a, b) =>
            a.heroKey.localeCompare(b.heroKey),
          ),
        ).toEqual(
          [...settledEnd].sort((a, b) => a.heroKey.localeCompare(b.heroKey)),
        );
        assertOwnSkinsRecoverable(restarted);
      },
    );
  });
});

const everyone = () => true;

describe("downloading friends' skins ahead", () => {
  const withOwnSkin = () =>
    world({
      installed: { [A]: new Set(["mine"]), [B]: new Set() },
      downloaded: new Set(OWN_SKINS),
    });

  it("downloads an ask friend's pick before the answer and puts it on only once answered", async () => {
    const w = withOwnSkin();

    await cycle(w, [alice], { downloadAhead: everyone });
    expect(w.log).toEqual(["download h1"]);
    expect([...here(w)]).toEqual(["mine"]);

    w.log = [];
    w.accepted.add(ACCEPT_H1);
    await cycle(w, [alice], { downloadAhead: everyone });
    expect(w.log).not.toContain("download h1");
    expect([...here(w)]).toEqual(["h1"]);
  });

  it("downloads nothing new when off, for an ignored or dismissed skin, or over an auto friend's own-skin refusal", async () => {
    const off = withOwnSkin();
    await cycle(off, [alice]);
    expect(off.log).toEqual([]);

    const ignored = withOwnSkin();
    await cycle(ignored, [{ ...alice, mode: "ignore" }], {
      downloadAhead: everyone,
    });
    expect(ignored.log).toEqual([]);

    const dismissed = withOwnSkin();
    dismissed.dismissed.add(dismissedKey("alice", "haze", "h1"));
    await cycle(dismissed, [alice], { downloadAhead: everyone });
    expect(dismissed.log).toEqual([]);

    const ownSkin = withOwnSkin();
    await cycle(ownSkin, [{ ...alice, mode: "auto" }], {
      downloadAhead: everyone,
    });
    expect(ownSkin.log).toEqual([]);
    expect([...here(ownSkin)]).toEqual(["mine"]);

    const unanswered = withOwnSkin();
    await cycle(unanswered, [alice], {
      downloadAhead: (memberId) => memberId !== "alice",
    });
    expect(unanswered.log).toEqual([]);
  });
});
