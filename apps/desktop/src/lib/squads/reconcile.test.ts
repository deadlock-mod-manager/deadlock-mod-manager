import { describe, expect, it } from "bun:test";
import { createProfileId } from "@/types/profiles";
import {
  friendPlacedModIds,
  type ProvenanceRecord,
  sameRecord,
} from "./provenance";
import { squadOffers } from "./offers";
import {
  dismissedKey,
  friendSkinId,
  parseDismissedKey,
  planReconciliation,
} from "./reconcile";
import type {
  InstallAction,
  MemberMode,
  ModVerdict,
  ReconcileAction,
  ReconciliationInput,
  ReconciliationPlan,
  RestoreAction,
  SkipReason,
  SquadMemberState,
} from "./reconcile.types";

const PROFILE = createProfileId("profile-a");

const member = (
  memberId: string,
  mode: MemberMode,
  heroes: Record<string, string[]>,
  revision = 1,
  online = true,
): SquadMemberState => ({
  memberId,
  mode,
  online,
  published: {
    revision,
    loadout: {
      version: "1",
      heroes: Object.entries(heroes).map(([heroKey, ids]) => ({
        heroKey,
        mods: ids.map((remoteId) => ({ remoteId, submissionType: "mod" })),
      })),
    },
  },
});

const tiered = (
  base: SquadMemberState,
  priorities: SquadMemberState["priorities"],
): SquadMemberState => ({ ...base, priorities });

const allowed = (overrides: Partial<ModVerdict> = {}): ModVerdict => ({
  inCatalog: true,
  skinForHero: true,
  nsfw: false,
  policyBlocked: false,
  installed: false,
  downloaded: true,
  ...overrides,
});

const record = (
  heroKey: string,
  memberId: string,
  placedRemoteId: string,
  displacedRemoteIds: string[] = [],
  pending = false,
): ProvenanceRecord => ({
  profileId: PROFILE,
  heroKey,
  memberId,
  placedRemoteId,
  displacedRemoteIds,
  state: pending ? "pending" : "settled",
});

type World = {
  activeSkins: Record<string, string[]>;
  records: ProvenanceRecord[];
  verdicts: Record<string, ModVerdict>;
  dismissed?: [memberId: string, heroKey: string, remoteId: string][];
};

type Scenario = World & {
  members: SquadMemberState[];
  allowNsfw?: boolean;
  gameRunning?: boolean;
  launching?: boolean;
  kept?: string[];
  /** Answered offers, with whether the answer covered taking the user's own skin off. */
  accepted?: [
    memberId: string,
    heroKey: string,
    remoteId: string,
    replacesOwnSkin: boolean,
  ][];
  downloadAhead?: string[];
};

const toInput = (scenario: Scenario): ReconciliationInput => {
  const installed = new Set(Object.values(scenario.activeSkins).flat());
  const verdicts = new Map(
    Object.entries(scenario.verdicts).map(([id, verdict]) => [
      id,
      { ...verdict, installed: installed.has(id) },
    ]),
  );
  return {
    profileId: PROFILE,
    members: scenario.members,
    offers: squadOffers(scenario.members),
    activeSkins: new Map(Object.entries(scenario.activeSkins)),
    records: scenario.records,
    verdicts,
    allowNsfw: scenario.allowNsfw ?? false,
    gameRunning: scenario.gameRunning ?? false,
    launching: scenario.launching ?? false,
    keepOwnSkinHeroes: new Set(scenario.kept),
    dismissed: new Set(
      (scenario.dismissed ?? []).map((entry) => dismissedKey(...entry)),
    ),
    accepted: new Map(
      (scenario.accepted ?? []).map(
        ([memberId, heroKey, remoteId, replacesOwnSkin]) => [
          friendSkinId(PROFILE, memberId, heroKey, remoteId),
          replacesOwnSkin,
        ],
      ),
    ),
    downloadAhead: new Set(scenario.downloadAhead),
  };
};

/** Plays the plan the way the executor will; `defer` changes nothing until the game exits. */
const apply = (scenario: Scenario, plan: ReconciliationPlan): Scenario => {
  const activeSkins = Object.fromEntries(
    Object.entries(scenario.activeSkins).map(([hero, ids]) => [hero, [...ids]]),
  );
  let records = [...scenario.records];
  const verdicts = { ...scenario.verdicts };
  const setSkins = (hero: string, remove: string[], add: string[]) => {
    const kept = (activeSkins[hero] ?? []).filter((id) => !remove.includes(id));
    activeSkins[hero] = [...kept, ...add.filter((id) => !kept.includes(id))];
  };
  const drop = (target: ProvenanceRecord) => {
    records = records.filter((r) => !sameRecord(r, target));
  };
  const install = (action: InstallAction) => {
    drop(action.record);
    setSkins(action.record.heroKey, action.uninstall, [action.mod.remoteId]);
    records.push({ ...action.record, state: "settled" });
  };
  const restore = (action: RestoreAction) => {
    setSkins(action.record.heroKey, action.uninstall, action.reinstall);
    drop(action.record);
  };

  for (const action of plan) {
    switch (action.kind) {
      case "download":
        verdicts[action.mod.remoteId] = {
          ...allowed(),
          ...verdicts[action.mod.remoteId],
          downloaded: true,
        };
        break;
      case "install":
        install(action);
        break;
      case "restore":
        restore(action);
        break;
      case "release":
        drop(action.record);
        break;
      case "skip":
      case "propose":
      case "defer":
        break;
    }
  }
  return { ...scenario, activeSkins, records, verdicts };
};

const plan = (scenario: Scenario) => planReconciliation(toInput(scenario));

/** The file and record changes of a plan, without the notices every plan repeats. */
const changes = (scenario: Scenario) =>
  plan(scenario).filter(
    (action) => action.kind !== "skip" && action.kind !== "propose",
  );

const reversed = <T>(items: readonly T[]): T[] =>
  items.map((_, index) => items[items.length - 1 - index]);

const kinds = (actions: ReconciliationPlan) =>
  actions.map((action) =>
    action.kind === "defer" ? `defer:${action.action.kind}` : action.kind,
  );

const scenario = (overrides: Partial<Scenario>): Scenario => ({
  members: [],
  activeSkins: {},
  records: [],
  verdicts: {},
  ...overrides,
});

const findAction = <K extends ReconcileAction["kind"]>(
  actions: ReconciliationPlan,
  kind: K,
): Extract<ReconcileAction, { kind: K }> => {
  for (const action of actions) {
    if (isKind(action, kind)) return action;
  }
  throw new Error(`No ${kind} action in plan`);
};

const isKind = <K extends ReconcileAction["kind"]>(
  action: ReconcileAction,
  kind: K,
): action is Extract<ReconcileAction, { kind: K }> => action.kind === kind;

describe("planReconciliation", () => {
  it("downloads then installs a friend skin on a bare hero, carrying the record to persist first", () => {
    const actions = plan(
      scenario({
        members: [member("alice", "auto", { haze: ["h1"] })],
        verdicts: { h1: allowed({ downloaded: false }) },
      }),
    );

    expect(actions).toEqual([
      { kind: "download", mod: { remoteId: "h1", submissionType: "mod" } },
      {
        kind: "install",
        mod: { remoteId: "h1", submissionType: "mod" },
        record: record("haze", "alice", "h1", [], true),
        uninstall: [],
      },
    ]);
  });

  describe("presence", () => {
    const offline = (mode: MemberMode = "auto") =>
      member("alice", mode, { haze: ["h1"] }, 1, false);

    it("puts nothing on for a member who is offline", () => {
      for (const mode of ["auto", "ask"] as const) {
        expect(
          plan(
            scenario({ members: [offline(mode)], verdicts: { h1: allowed() } }),
          ),
        ).toEqual([
          {
            kind: "skip",
            heroKey: "haze",
            memberId: "alice",
            remoteId: "h1",
            reason: "offline",
          },
        ]);
      }
    });

    it("keeps an offline member's skin on until the next launch, then puts the own skin back", () => {
      const placed = scenario({
        members: [offline()],
        activeSkins: { haze: ["h1"] },
        records: [record("haze", "alice", "h1", ["mine"])],
        verdicts: { h1: allowed(), mine: allowed() },
      });

      expect(plan(placed)).toEqual([]);
      expect(plan({ ...placed, gameRunning: true })).toEqual([]);

      const launch = { ...placed, launching: true };
      expect(plan(launch)).toEqual([
        {
          kind: "restore",
          record: record("haze", "alice", "h1", ["mine"]),
          uninstall: ["h1"],
          reinstall: ["mine"],
        },
        {
          kind: "skip",
          heroKey: "haze",
          memberId: "alice",
          remoteId: "h1",
          reason: "offline",
        },
      ]);
      const restored = apply(launch, plan(launch));
      expect(restored.activeSkins).toEqual({ haze: ["mine"] });
      expect(changes({ ...restored, launching: false })).toEqual([]);
    });

    it("leaves an online member's skin on at launch", () => {
      expect(
        plan(
          scenario({
            members: [member("alice", "auto", { haze: ["h1"] })],
            activeSkins: { haze: ["h1"] },
            records: [record("haze", "alice", "h1")],
            verdicts: { h1: allowed() },
            launching: true,
          }),
        ),
      ).toEqual([]);
    });
  });

  describe("own skin protection", () => {
    const ownSkin = {
      activeSkins: { haze: ["mine"] },
      verdicts: { h1: allowed() },
    };

    it("never replaces the user's own skin in auto mode", () => {
      const actions = plan(
        scenario({
          ...ownSkin,
          members: [member("alice", "auto", { haze: ["h1"] })],
        }),
      );

      expect(actions).toEqual([
        {
          kind: "skip",
          heroKey: "haze",
          memberId: "alice",
          remoteId: "h1",
          reason: "own-skin",
        },
      ]);
    });

    it("proposes the swap in ask mode, flagged as replacing the own skin", () => {
      const actions = plan(
        scenario({
          ...ownSkin,
          members: [member("alice", "ask", { haze: ["h1"] })],
        }),
      );

      expect(actions).toEqual([
        {
          kind: "propose",
          memberId: "alice",
          heroKey: "haze",
          mod: { remoteId: "h1", submissionType: "mod" },
          replacesOwnSkin: true,
        },
      ]);
    });

    it("proposes without the flag on a bare hero and downloads nothing unasked", () => {
      const actions = plan(
        scenario({
          members: [member("alice", "ask", { haze: ["h1"] })],
          verdicts: { h1: allowed({ downloaded: false }) },
        }),
      );

      expect(kinds(actions)).toEqual(["propose"]);
      expect(findAction(actions, "propose").replacesOwnSkin).toBe(false);
    });

    it("downloads an unanswered offer ahead only for members answered everywhere", () => {
      const start = scenario({
        members: [member("alice", "ask", { haze: ["h1"] })],
        verdicts: { h1: allowed({ downloaded: false }) },
        downloadAhead: ["alice"],
      });

      expect(kinds(plan(start))).toEqual(["download", "propose"]);
      expect(kinds(plan(apply(start, plan(start))))).toEqual(["propose"]);
    });

    it("puts an accepted offer on like an auto member's skin, downloading it first", () => {
      const actions = plan(
        scenario({
          ...ownSkin,
          members: [member("alice", "ask", { haze: ["h1"] })],
          verdicts: { ...ownSkin.verdicts, h1: allowed({ downloaded: false }) },
          accepted: [["alice", "haze", "h1", true]],
        }),
      );

      expect(kinds(actions)).toEqual(["download", "install", "propose"]);
      expect(findAction(actions, "install")).toEqual({
        kind: "install",
        mod: { remoteId: "h1", submissionType: "mod" },
        record: record("haze", "alice", "h1", ["mine"], true),
        uninstall: ["mine"],
      });
    });

    it("asks again once an accepted offer starts replacing the own skin", () => {
      const actions = plan(
        scenario({
          ...ownSkin,
          members: [member("alice", "ask", { haze: ["h1"] })],
          accepted: [["alice", "haze", "h1", false]],
        }),
      );

      expect(kinds(actions)).toEqual(["propose"]);
    });

    it("leaves a proposal as the hero's pick instead of falling through", () => {
      const actions = plan(
        scenario({
          members: [
            member("alice", "ask", { haze: ["h1"] }),
            member("bob", "auto", { haze: ["h2"] }),
          ],
          verdicts: { h1: allowed(), h2: allowed() },
        }),
      );

      expect(kinds(actions)).toEqual(["propose"]);
    });

    it("does nothing when the friend's skin is already the user's own", () => {
      const actions = plan(
        scenario({
          members: [member("alice", "auto", { haze: ["h1"] })],
          activeSkins: { haze: ["h1"] },
          verdicts: { h1: allowed() },
        }),
      );

      expect(actions).toEqual([]);
    });
  });

  describe("two members on the same hero", () => {
    it("picks the first member in join order", () => {
      const install = findAction(
        plan(
          scenario({
            members: [
              member("alice", "auto", { haze: ["h1"] }),
              member("bob", "auto", { haze: ["h2"] }),
            ],
            verdicts: { h1: allowed(), h2: allowed() },
          }),
        ),
        "install",
      );

      expect(install.record.memberId).toBe("alice");
    });

    it("keeps a valid skin a later member already placed", () => {
      const actions = plan(
        scenario({
          members: [
            member("alice", "auto", { haze: ["h1"] }),
            member("bob", "auto", { haze: ["h2"] }),
          ],
          activeSkins: { haze: ["h2"] },
          records: [record("haze", "bob", "h2")],
          verdicts: { h1: allowed(), h2: allowed() },
        }),
      );

      expect(actions).toEqual([]);
    });

    it("keeps a placed skin when an earlier mod of the same member becomes allowed", () => {
      const actions = plan(
        scenario({
          members: [member("alice", "auto", { haze: ["a1", "h1"] })],
          activeSkins: { haze: ["h1"] },
          records: [record("haze", "alice", "h1")],
          verdicts: { a1: allowed(), h1: allowed() },
        }),
      );

      expect(actions).toEqual([]);
    });

    it("skips a blocked first member and picks the next", () => {
      const actions = plan(
        scenario({
          members: [
            member("alice", "auto", { haze: ["h1"] }),
            member("bob", "auto", { haze: ["h2"] }),
          ],
          verdicts: { h1: allowed({ policyBlocked: true }), h2: allowed() },
        }),
      );

      expect(kinds(actions)).toEqual(["install", "skip"]);
      expect(findAction(actions, "skip").memberId).toBe("alice");
      expect(findAction(actions, "install").record.memberId).toBe("bob");
    });
  });

  describe("main hero priority", () => {
    const alicePlaced = (displaced: string[] = []) => ({
      activeSkins: { haze: ["h1", ...displaced] },
      records: [record("haze", "alice", "h1", displaced)],
    });

    it.each([
      ["top priority over none", undefined, { haze: "top" }],
      ["top priority over priority", { haze: "high" }, { haze: "top" }],
      [
        "priority over a tier on another hero",
        { yamato: "top" },
        { haze: "high" },
      ],
    ] as const)(
      "gives the hero to %s, whatever the join order",
      (_, alicePriorities, bobPriorities) => {
        const install = findAction(
          plan(
            scenario({
              members: [
                tiered(
                  member("alice", "auto", { haze: ["h1"] }),
                  alicePriorities,
                ),
                tiered(member("bob", "auto", { haze: ["h2"] }), bobPriorities),
              ],
              verdicts: { h1: allowed(), h2: allowed() },
            }),
          ),
          "install",
        );

        expect(install.record.memberId).toBe("bob");
      },
    );

    it("hands a placed skin to a higher tier once, then never swaps back", () => {
      let world = scenario({
        ...alicePlaced(),
        members: [
          member("alice", "auto", { haze: ["h1"] }),
          tiered(member("bob", "auto", { haze: ["h2"] }), { haze: "top" }),
        ],
        verdicts: { h1: allowed(), h2: allowed() },
      });
      const first = plan(world);
      expect(kinds(first)).toEqual(["restore", "install"]);
      expect(findAction(first, "install").record).toEqual(
        record("haze", "bob", "h2", [], true),
      );

      for (let cycle = 0; cycle < 3; cycle++) {
        world = apply(world, plan(world));
        expect(world.activeSkins.haze).toEqual(["h2"]);
        expect(plan(world)).toEqual([]);
      }
    });

    it("keeps the placed skin against an equal tier", () => {
      const actions = plan(
        scenario({
          ...alicePlaced(),
          members: [
            tiered(member("bob", "auto", { haze: ["h2"] }), { haze: "high" }),
            tiered(member("alice", "auto", { haze: ["h1"] }), { haze: "high" }),
          ],
          verdicts: { h1: allowed(), h2: allowed() },
        }),
      );

      expect(actions).toEqual([]);
    });

    it("takes nothing for an offline higher tier", () => {
      const actions = plan(
        scenario({
          ...alicePlaced(),
          members: [
            member("alice", "auto", { haze: ["h1"] }),
            tiered(member("bob", "auto", { haze: ["h2"] }, 1, false), {
              haze: "top",
            }),
          ],
          verdicts: { h1: allowed(), h2: allowed() },
        }),
      );

      expect(actions).toEqual([]);
    });

    it("leaves a placed skin alone when the higher tier publishes the same mod", () => {
      const actions = plan(
        scenario({
          ...alicePlaced(),
          members: [
            member("alice", "auto", { haze: ["h1"] }),
            tiered(member("bob", "auto", { haze: ["h1"] }), { haze: "top" }),
          ],
          verdicts: { h1: allowed() },
        }),
      );

      expect(actions).toEqual([]);
    });

    it("keeps a placed skin that displaced the user's own when a higher tier could not replace it", () => {
      const start = scenario({
        ...alicePlaced(["mine"]),
        activeSkins: { haze: ["h1"] },
        members: [
          member("alice", "auto", { haze: ["h1"] }),
          tiered(member("bob", "auto", { haze: ["h2"] }), { haze: "top" }),
        ],
        verdicts: { h1: allowed(), h2: allowed(), mine: allowed() },
      });

      expect(plan(start)).toEqual([]);
    });

    it("keeps a placed skin when the higher tier is only proposed", () => {
      const actions = plan(
        scenario({
          ...alicePlaced(),
          members: [
            member("alice", "auto", { haze: ["h1"] }),
            tiered(member("bob", "ask", { haze: ["h2"] }), { haze: "top" }),
          ],
          verdicts: { h1: allowed(), h2: allowed() },
        }),
      );

      expect(actions).toEqual([]);
    });
  });

  describe("filters", () => {
    const blockedCases: [SkipReason, ModVerdict | undefined, boolean][] = [
      ["not-in-catalog", undefined, false],
      ["not-in-catalog", allowed({ inCatalog: false }), false],
      ["not_a_skin_for_hero", allowed({ skinForHero: false }), false],
      ["policy-blocked", allowed({ policyBlocked: true }), true],
      ["nsfw-blocked", allowed({ nsfw: true }), false],
      ["nsfw-blocked", allowed({ nsfw: undefined }), false],
    ];

    it.each(blockedCases)("skips with %s", (reason, verdict, allowNsfw) => {
      const actions = plan(
        scenario({
          members: [member("alice", "auto", { haze: ["h1"] })],
          verdicts: verdict ? { h1: verdict } : {},
          allowNsfw,
        }),
      );

      expect(actions).toEqual([
        {
          kind: "skip",
          heroKey: "haze",
          memberId: "alice",
          remoteId: "h1",
          reason,
        },
      ]);
    });

    it("allows NSFW and unknown NSFW status when the user allows NSFW", () => {
      const actions = plan(
        scenario({
          members: [
            member("alice", "auto", { haze: ["h1"], vindicta: ["v1"] }),
          ],
          verdicts: {
            h1: allowed({ nsfw: true }),
            v1: allowed({ nsfw: undefined }),
          },
          allowNsfw: true,
        }),
      );

      expect(kinds(actions)).toEqual(["install", "install"]);
    });

    it("falls back to the member's next mod for the hero when the first is blocked", () => {
      const actions = plan(
        scenario({
          members: [member("alice", "auto", { haze: ["h1", "h2"] })],
          verdicts: { h1: allowed({ policyBlocked: true }), h2: allowed() },
        }),
      );

      expect(kinds(actions)).toEqual(["install", "skip"]);
      expect(findAction(actions, "install").mod.remoteId).toBe("h2");
    });

    it("never picks a sound mod as the hero's skin", () => {
      const actions = plan(
        scenario({
          members: [
            {
              memberId: "alice",
              mode: "auto",
              online: true,
              published: {
                revision: 1,
                loadout: {
                  version: "1",
                  heroes: [
                    {
                      heroKey: "haze",
                      mods: [
                        { remoteId: "a-voice", submissionType: "sound" },
                        { remoteId: "h1", submissionType: "mod" },
                      ],
                    },
                  ],
                },
              },
            },
          ],
          verdicts: { "a-voice": allowed(), h1: allowed() },
        }),
      );

      expect(findAction(actions, "install").mod.remoteId).toBe("h1");
    });

    it("never proposes a mod that is not a skin for the hero", () => {
      const actions = plan(
        scenario({
          members: [member("alice", "ask", { haze: ["map"] })],
          verdicts: { map: allowed({ skinForHero: false }) },
        }),
      );

      expect(kinds(actions)).toEqual(["skip"]);
      expect(findAction(actions, "skip").reason).toBe("not_a_skin_for_hero");
    });

    it.each([
      [
        "one member",
        [member("alice", "auto", { haze: ["w1"], wraith: ["w1"] })],
      ],
      [
        "two members",
        [
          member("alice", "auto", { wraith: ["w1"] }),
          member("bob", "auto", { haze: ["w1"] }),
        ],
      ],
    ] satisfies [string, SquadMemberState[]][])(
      "takes a mod filed under several heroes by %s as a skin for none",
      (_, members) => {
        const actions = plan(
          scenario({ members, verdicts: { w1: allowed() } }),
        );

        expect(
          actions.map((action) => [
            action.kind,
            action.kind === "skip" && action.reason,
          ]),
        ).toEqual([
          ["skip", "not_a_skin_for_hero"],
          ["skip", "not_a_skin_for_hero"],
        ]);
      },
    );
  });

  describe("dismissed skins", () => {
    const dismissedH1 = (mode: MemberMode, ids = ["h1"]) =>
      scenario({
        members: [member("alice", mode, { haze: ids })],
        verdicts: { h1: allowed(), h2: allowed() },
        dismissed: [["alice", "haze", "h1"]],
      });

    it.each(["auto", "ask"] satisfies MemberMode[])(
      "never puts a dismissed skin back in %s mode",
      (mode) => {
        expect(plan(dismissedH1(mode))).toEqual([
          {
            kind: "skip",
            heroKey: "haze",
            memberId: "alice",
            remoteId: "h1",
            reason: "dismissed",
          },
        ]);
      },
    );

    it("installs another skin the member publishes for the hero", () => {
      const actions = plan(dismissedH1("auto", ["h2"]));

      expect(kinds(actions)).toEqual(["install"]);
      expect(findAction(actions, "install").mod.remoteId).toBe("h2");
    });

    it("keeps the dismissal to that member", () => {
      const actions = plan({
        ...dismissedH1("auto"),
        members: [member("bob", "auto", { haze: ["h1"] })],
      });

      expect(kinds(actions)).toEqual(["install"]);
    });

    it("stays off once the user removed the placed skin", () => {
      const removed = scenario({
        members: [member("alice", "auto", { haze: ["h1"] })],
        activeSkins: { haze: [] },
        records: [record("haze", "alice", "h1")],
        verdicts: { h1: allowed() },
        dismissed: [["alice", "haze", "h1"]],
      });
      const actions = plan(removed);

      expect(kinds(actions)).toEqual(["release", "skip"]);
      expect(changes(apply(removed, actions))).toEqual([]);
    });
  });

  describe("restoring friend-placed skins", () => {
    const placed = {
      activeSkins: { haze: ["h1"] },
      records: [record("haze", "alice", "h1", ["mine"])],
      verdicts: { h1: allowed(), mine: allowed() },
    };
    const restoreOf = (members: SquadMemberState[], verdict = allowed()) =>
      plan(
        scenario({
          ...placed,
          members,
          verdicts: { ...placed.verdicts, h1: verdict },
        }),
      );
    const expectedRestore: RestoreAction = {
      kind: "restore",
      record: record("haze", "alice", "h1", ["mine"]),
      uninstall: ["h1"],
      reinstall: ["mine"],
    };

    it.each([
      ["the member left", [], allowed()],
      [
        "the mod became blocked",
        [member("alice", "auto", { haze: ["h1"] })],
        allowed({ policyBlocked: true }),
      ],
      [
        "the mod is NSFW and squads are not allowed NSFW",
        [member("alice", "auto", { haze: ["h1"] })],
        allowed({ nsfw: true }),
      ],
      [
        "the member stopped sharing",
        [{ memberId: "alice", mode: "auto", published: null, online: true }],
        allowed(),
      ],
      [
        "the mod is not a skin for the hero",
        [member("alice", "auto", { haze: ["h1"] })],
        allowed({ skinForHero: false }),
      ],
      [
        "the member switched to ignore",
        [member("alice", "ignore", { haze: ["h1"] })],
        allowed(),
      ],
    ] satisfies [string, SquadMemberState[], ModVerdict][])(
      "restores when %s",
      (_, members, verdict) => {
        expect(restoreOf(members, verdict)[0]).toEqual(expectedRestore);
      },
    );

    it("restores the displaced skin and then protects it when the member changes skin in auto mode", () => {
      const actions = plan(
        scenario({
          ...placed,
          members: [member("alice", "auto", { haze: ["h2"] }, 2)],
          verdicts: { ...placed.verdicts, h2: allowed() },
        }),
      );

      expect(kinds(actions)).toEqual(["restore", "skip"]);
      expect(findAction(actions, "skip").reason).toBe("own-skin");
    });

    it("restores and installs the new skin when nothing was displaced", () => {
      const actions = plan(
        scenario({
          activeSkins: { haze: ["h1"] },
          records: [record("haze", "alice", "h1")],
          members: [member("alice", "auto", { haze: ["h2"] }, 2)],
          verdicts: { h1: allowed(), h2: allowed() },
        }),
      );

      expect(kinds(actions)).toEqual(["restore", "install"]);
      expect(findAction(actions, "install").record).toEqual(
        record("haze", "alice", "h2", [], true),
      );
    });
  });

  describe("crash repair", () => {
    it("finishes a swap whose record was written before the files changed", () => {
      const pending = record("haze", "alice", "h1", ["mine"], true);
      const actions = plan(
        scenario({
          members: [member("alice", "ask", { haze: ["h1"] })],
          activeSkins: { haze: ["mine"] },
          records: [pending],
          verdicts: { h1: allowed(), mine: allowed() },
        }),
      );

      expect(actions).toEqual([
        {
          kind: "install",
          mod: { remoteId: "h1", submissionType: "mod" },
          record: pending,
          uninstall: ["mine"],
        },
      ]);
    });

    it("restores an interrupted swap approved on a server the user has left", () => {
      const abandoned: ProvenanceRecord = {
        ...record("haze", "alice", "h1", ["mine"], true),
        state: "undoing",
      };
      const restored = plan(
        scenario({
          members: [],
          activeSkins: { haze: [] },
          records: [abandoned],
          verdicts: { h1: allowed(), mine: allowed() },
        }),
      );
      expect(restored).toEqual([
        {
          kind: "restore",
          record: abandoned,
          uninstall: [],
          reinstall: ["mine"],
        },
      ]);

      const stillThere = plan(
        scenario({
          members: [member("alice", "ask", { haze: ["h1"] })],
          activeSkins: { haze: ["mine"] },
          records: [abandoned],
          verdicts: { h1: allowed(), mine: allowed() },
        }),
      );
      expect(kinds(stillThere)).not.toContain("install");
      expect(kinds(stillThere)).toContain("restore");
    });

    it("settles a record whose swap finished before it could be marked done", () => {
      const unsettled = record("haze", "alice", "h1", [], true);
      const start = scenario({
        members: [member("alice", "auto", { haze: ["h1"] })],
        activeSkins: { haze: ["h1"] },
        records: [unsettled],
        verdicts: { h1: allowed() },
      });
      const actions = plan(start);

      expect(kinds(actions)).toEqual(["install"]);
      expect(apply(start, actions).records).toEqual([
        record("haze", "alice", "h1"),
      ]);
    });

    it("puts the displaced skin back when a restore was cut short", () => {
      const restoring = record("haze", "alice", "h1", ["mine"], true);
      const actions = plan(
        scenario({
          members: [],
          activeSkins: { haze: [] },
          records: [restoring],
          verdicts: { h1: allowed(), mine: allowed() },
        }),
      );

      expect(actions).toEqual([
        {
          kind: "restore",
          record: restoring,
          uninstall: [],
          reinstall: ["mine"],
        },
      ]);
    });

    it("releases a settled record whose skin the user switched back to their own", () => {
      const settled = record("haze", "alice", "h1", ["mine"]);
      const actions = plan(
        scenario({
          members: [member("alice", "auto", { haze: ["h1"] })],
          activeSkins: { haze: ["mine"] },
          records: [settled],
          verdicts: { h1: allowed(), mine: allowed() },
        }),
      );

      expect(kinds(actions)).toEqual(["release", "skip"]);
      expect(findAction(actions, "skip").reason).toBe("own-skin");
    });

    it("releases the record without touching files once the user put their own skin on", () => {
      const stale = record("haze", "alice", "h1", ["mine"], true);
      const actions = plan(
        scenario({
          members: [member("alice", "auto", { haze: ["h1"] })],
          activeSkins: { haze: ["picked"] },
          records: [stale],
          verdicts: { h1: allowed(), mine: allowed() },
        }),
      );

      expect(actions).toEqual([
        { kind: "release", record: stale },
        {
          kind: "skip",
          heroKey: "haze",
          memberId: "alice",
          remoteId: "h1",
          reason: "own-skin",
        },
      ]);
    });
  });

  describe("heroes the user keeps their own skin on", () => {
    it("neither proposes nor downloads an ask member's skin", () => {
      expect(
        plan(
          scenario({
            members: [member("alice", "ask", { haze: ["h1"] })],
            verdicts: { h1: allowed({ downloaded: false }) },
            kept: ["haze"],
          }),
        ),
      ).toEqual([]);
    });

    it("neither downloads nor installs an auto member's skin on a hero with no skin of the user's", () => {
      expect(
        plan(
          scenario({
            members: [member("alice", "auto", { haze: ["h1"] })],
            verdicts: { h1: allowed({ downloaded: false }) },
            kept: ["haze"],
          }),
        ),
      ).toEqual([]);
    });

    it("puts the user's own skin back once the game is closed, then plans nothing", () => {
      const placed = scenario({
        members: [member("alice", "auto", { haze: ["h1"] })],
        activeSkins: { haze: ["h1"] },
        records: [record("haze", "alice", "h1", ["own"])],
        verdicts: { h1: allowed(), own: allowed() },
        kept: ["haze"],
      });

      expect(kinds(plan({ ...placed, gameRunning: true }))).toEqual([
        "defer:restore",
      ]);
      const actions = plan(placed);
      expect(actions).toEqual([
        {
          kind: "restore",
          record: record("haze", "alice", "h1", ["own"]),
          uninstall: ["h1"],
          reinstall: ["own"],
        },
      ]);
      expect(plan(apply(placed, actions))).toEqual([]);
    });

    it("still releases a friend skin the user already took off", () => {
      const settled = record("haze", "alice", "h1", ["own"]);
      expect(
        plan(
          scenario({
            members: [member("alice", "auto", { haze: ["h1"] })],
            activeSkins: { haze: ["own"] },
            records: [settled],
            verdicts: { h1: allowed(), own: allowed() },
            kept: ["haze"],
          }),
        ),
      ).toEqual([{ kind: "release", record: settled }]);
    });
  });

  it("does nothing for an ignored member", () => {
    expect(
      plan(
        scenario({
          members: [member("alice", "ignore", { haze: ["h1"] })],
          verdicts: { h1: allowed({ policyBlocked: true }) },
        }),
      ),
    ).toEqual([]);
  });

  it("keeps a placed skin an ignored member files under another hero", () => {
    expect(
      plan(
        scenario({
          members: [
            member("alice", "auto", { haze: ["h1"] }),
            member("carol", "ignore", { wraith: ["h1"] }),
          ],
          activeSkins: { haze: ["h1"] },
          records: [record("haze", "alice", "h1")],
          verdicts: { h1: allowed() },
        }),
      ),
    ).toEqual([]);
  });

  it("leaves records of other profiles alone", () => {
    const other = {
      ...record("haze", "alice", "h1"),
      profileId: createProfileId("profile-b"),
    };
    expect(plan(scenario({ records: [other] }))).toEqual([]);
  });

  describe("while the game runs", () => {
    const running = scenario({
      members: [
        member("alice", "auto", { haze: ["h1"], vindicta: ["v1"] }),
        member("bob", "ask", { paradox: ["p1"] }),
      ],
      activeSkins: { yamato: ["y1"] },
      records: [record("yamato", "carol", "y1")],
      verdicts: {
        h1: allowed({ downloaded: false }),
        v1: allowed({ policyBlocked: true }),
        p1: allowed(),
        y1: allowed(),
      },
      gameRunning: true,
    });

    it("defers file changes but still downloads, proposes and skips", () => {
      expect(kinds(plan(running))).toEqual([
        "defer:restore",
        "download",
        "defer:install",
        "propose",
        "skip",
      ]);
    });

    it("replans to the same deferred changes once the downloads are done", () => {
      const first = plan(running);
      const second = changes(apply(running, first));

      expect(second).toEqual(first.filter((action) => action.kind === "defer"));
    });

    it("defers an accepted offer, so it can show from the next match", () => {
      expect(
        kinds(
          changes({ ...running, accepted: [["bob", "paradox", "p1", false]] }),
        ),
      ).toEqual([
        "defer:restore",
        "download",
        "defer:install",
        "defer:install",
      ]);
    });
  });

  describe("idempotence", () => {
    const scenarios: [string, Scenario][] = [
      [
        "mixed squad",
        scenario({
          members: [
            member("alice", "auto", {
              haze: ["h1"],
              vindicta: ["v1"],
              yamato: ["y2"],
            }),
            member("bob", "ask", { paradox: ["p1"], haze: ["h2"] }),
            member("carol", "ignore", { seven: ["s1"] }),
          ],
          activeSkins: { paradox: ["mine"], seven: ["s1"], yamato: ["y1"] },
          records: [
            record("seven", "carol", "s1", ["old"]),
            record("yamato", "alice", "y1"),
          ],
          verdicts: {
            h1: allowed({ downloaded: false }),
            h2: allowed(),
            v1: allowed({ nsfw: undefined }),
            p1: allowed(),
            s1: allowed(),
            y1: allowed(),
            y2: allowed(),
            old: allowed(),
            mine: allowed(),
          },
        }),
      ],
      [
        "interrupted swap",
        scenario({
          members: [member("alice", "auto", { haze: ["h1"] })],
          activeSkins: { haze: [] },
          records: [record("haze", "alice", "h1", [], true)],
          verdicts: { h1: allowed({ downloaded: false }) },
        }),
      ],
      [
        "user override",
        scenario({
          members: [member("alice", "auto", { haze: ["h1"] })],
          activeSkins: { haze: ["picked"] },
          records: [record("haze", "alice", "h1", ["mine"])],
          verdicts: { h1: allowed() },
        }),
      ],
    ];

    it.each(scenarios)("replans %s to no changes", (_, start) => {
      const first = plan(start);
      expect(first.length).toBeGreaterThan(0);
      expect(changes(apply(start, first))).toEqual([]);
    });

    it("an accepted proposal stays put on the next plan", () => {
      const start = scenario({
        members: [member("alice", "ask", { haze: ["h1"] })],
        activeSkins: { haze: ["mine"] },
        verdicts: { h1: allowed(), mine: allowed() },
        accepted: [["alice", "haze", "h1", true]],
      });
      const accepted = apply(start, plan(start));

      expect(plan(accepted)).toEqual([]);
      expect(accepted.activeSkins.haze).toEqual(["h1"]);
    });
  });

  it("orders actions by phase then hero, whatever order the input arrives in", () => {
    const start = scenario({
      members: [
        member("alice", "auto", {
          yamato: ["y2"],
          haze: ["h1"],
          abrams: ["a1"],
        }),
        member("bob", "auto", { vindicta: ["v1"] }),
      ],
      activeSkins: { yamato: ["y1"], seven: ["s1"] },
      records: [
        record("yamato", "alice", "y1"),
        record("seven", "carol", "s1"),
      ],
      verdicts: {
        y2: allowed({ downloaded: false }),
        h1: allowed({ downloaded: false }),
        a1: allowed(),
        v1: allowed({ policyBlocked: true }),
        y1: allowed(),
        s1: allowed(),
      },
    });
    const shuffled: Scenario = {
      ...start,
      members: start.members.map((m) => ({
        ...m,
        published: m.published && {
          ...m.published,
          loadout: {
            ...m.published.loadout,
            heroes: reversed(m.published.loadout.heroes),
          },
        },
      })),
      activeSkins: Object.fromEntries(
        reversed(Object.entries(start.activeSkins)),
      ),
      records: reversed(start.records),
      verdicts: Object.fromEntries(reversed(Object.entries(start.verdicts))),
    };

    const actions = plan(start);
    expect(plan(shuffled)).toEqual(actions);
    expect(
      actions.map((action) =>
        action.kind === "restore"
          ? `restore:${action.record.heroKey}`
          : action.kind === "download"
            ? `download:${action.mod.remoteId}`
            : action.kind === "install"
              ? `install:${action.record.heroKey}`
              : action.kind === "skip"
                ? `skip:${action.heroKey}`
                : action.kind,
      ),
    ).toEqual([
      "restore:seven",
      "restore:yamato",
      "download:h1",
      "download:y2",
      "install:abrams",
      "install:haze",
      "install:yamato",
      "skip:vindicta",
    ]);
  });
});

describe("friendPlacedModIds", () => {
  it("lists the mods friends placed", () => {
    expect(
      friendPlacedModIds([
        record("haze", "alice", "h1"),
        record("seven", "bob", "s1"),
      ]),
    ).toEqual(new Set(["h1", "s1"]));
  });
});

describe("parseDismissedKey", () => {
  it("reads back the parts of a dismissal, even with a colon in the hero", () => {
    expect(parseDismissedKey(dismissedKey("alice", "a:b", "h1"))).toEqual({
      memberId: "alice",
      heroKey: "a:b",
      remoteId: "h1",
    });
    expect(parseDismissedKey("no-separator")).toBeNull();
    expect(parseDismissedKey("one:sep")).toBeNull();
  });
});
