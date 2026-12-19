import { describe, expect, it } from "bun:test";
import type { Squad, SquadMember } from "@deadlock-mods/shared";
import { ModCategory } from "@/lib/constants";
import type { HeroSelectableMod } from "@/lib/mods/hero-mods";
import {
  memberReceptionKey,
  type ReceptionMode,
  selectAllowNsfwFromSquads,
} from "@/lib/store/slices/squads";
import { ModStatus } from "@/types/mods";
import { createProfileId } from "@/types/profiles";
import { squadOffers } from "./offers";
import type { ProvenanceRecord } from "./provenance";
import {
  activeSkinsByHero,
  type CatalogEntry,
  downloadAheadMembers,
  filesToDownload,
  friendSkinHeroes,
  friendSkinsToInstall,
  isSettling,
  outdatedRecords,
  type ReceptionSettings,
  receiverVerdicts,
  receptionSignature,
  squadMembers,
  staleDismissals,
} from "./reception-input";
import { dismissedKey, planReconciliation } from "./reconcile";
import type {
  InstallAction,
  ReconciliationPlan,
  SquadMemberState,
} from "./reconcile.types";

const SELF = "76561198000000000";
const ALICE = "76561198000000001";
const BOB = "76561198000000002";
const CAROL = "76561198000000003";
const DAVE = "76561198000000004";
const NOW = Date.parse("2026-11-01T12:00:00.000Z");
const minutesAgo = (minutes: number) =>
  new Date(NOW - minutes * 60_000).toISOString();

const reception = (
  memberReception: Record<string, ReceptionMode> = {},
  overrides: Partial<ReceptionSettings> = {},
): ReceptionSettings => ({
  memberReception,
  receptionDefault: "ask",
  askOnlySquads: [],
  onlyWhenOnline: true,
  ...overrides,
});

const loadout = (heroKey: string, remoteId: string) => ({
  revision: 3,
  updatedAt: "2026-11-01T00:00:00.000Z",
  loadout: {
    version: "1" as const,
    heroes: [{ heroKey, mods: [{ remoteId, submissionType: "mod" as const }] }],
  },
});

const squadMember = (
  steamId: string,
  joinedAt: string,
  overrides: Partial<SquadMember> = {},
): SquadMember => ({
  steamId,
  sharesSkins: true,
  joinedAt,
  loadout: loadout("Haze", `${steamId}-skin`),
  ...overrides,
});

const squad = (id: string, members: SquadMember[]): Squad => ({
  id,
  name: id,
  ownerSteamId: SELF,
  expiresAt: null,
  createdAt: "2026-10-01T00:00:00.000Z",
  members,
});

describe("squadMembers", () => {
  it("holds back a DMM friend's skins while the game runs until they play with the user", () => {
    const squads = [
      squad("friends", [
        squadMember(SELF, "2026-10-01T00:00:00.000Z"),
        squadMember(ALICE, "2026-10-02T00:00:00.000Z", {
          playingWithMe: true,
        }),
        squadMember(BOB, "2026-10-03T00:00:00.000Z", {
          playingWithMe: false,
          lastSeenAt: minutesAgo(1),
        }),
      ]),
    ];
    const members = squadMembers(squads, SELF, reception({}), NOW, true);

    expect(members.map(({ memberId, online }) => [memberId, online])).toEqual([
      [ALICE, true],
      [BOB, false],
    ]);
  });

  it("counts an online DMM friend not in another match or queue before the game runs, when no team can say who plays together", () => {
    const squads = [
      squad("friends", [
        squadMember(SELF, "2026-10-01T00:00:00.000Z"),
        squadMember(ALICE, "2026-10-02T00:00:00.000Z", {
          playingWithMe: false,
          lastSeenAt: minutesAgo(1),
          inGame: true,
          activity: { phase: "hideout" },
        }),
        squadMember(BOB, "2026-10-03T00:00:00.000Z", {
          playingWithMe: false,
          lastSeenAt: minutesAgo(30),
        }),
        squadMember(CAROL, "2026-10-04T00:00:00.000Z", {
          playingWithMe: false,
          lastSeenAt: minutesAgo(1),
          inGame: true,
          activity: { phase: "match" },
        }),
        squadMember(DAVE, "2026-10-05T00:00:00.000Z", {
          playingWithMe: false,
          lastSeenAt: minutesAgo(1),
          inGame: true,
          activity: { phase: "queue" },
        }),
      ]),
    ];
    const members = squadMembers(
      squads,
      SELF,
      reception({}, { onlyWhenOnline: false }),
      NOW,
      false,
    );

    expect(members.map(({ memberId, online }) => [memberId, online])).toEqual([
      [ALICE, true],
      [BOB, false],
      [CAROL, false],
      [DAVE, false],
    ]);
  });

  it("lists everyone else once, in join order, with the strictest reception picked for them", () => {
    const squads = [
      squad("one", [
        squadMember(SELF, "2026-10-01T00:00:00.000Z"),
        squadMember(BOB, "2026-10-03T00:00:00.000Z", { sharesSkins: false }),
        squadMember(ALICE, "2026-10-05T00:00:00.000Z"),
      ]),
      squad("two", [
        squadMember(ALICE, "2026-10-04T00:00:00.000Z"),
        squadMember(BOB, "2026-10-02T00:00:00.000Z"),
      ]),
    ];
    const members = squadMembers(
      squads,
      SELF,
      reception({
        [memberReceptionKey("one", ALICE)]: "auto",
        [memberReceptionKey("two", ALICE)]: "ignore",
        [memberReceptionKey("one", BOB)]: "auto",
        [memberReceptionKey("two", BOB)]: "auto",
      }),
      NOW,
      false,
    );

    expect(members).toEqual([
      {
        memberId: BOB,
        mode: "auto",
        published: loadout("Haze", `${BOB}-skin`),
        online: true,
      },
      {
        memberId: ALICE,
        mode: "ignore",
        published: loadout("Haze", `${ALICE}-skin`),
        online: true,
      },
    ]);
  });

  it("asks by default and publishes nothing for a member who does not share", () => {
    const members = squadMembers(
      [
        squad("one", [
          squadMember(ALICE, "2026-10-05T00:00:00.000Z", {
            sharesSkins: false,
          }),
        ]),
      ],
      SELF,
      reception(),
      NOW,
      false,
    );

    expect(members).toEqual([
      { memberId: ALICE, mode: "ask", published: null, online: true },
    ]);
  });

  it("asks, and never applies by itself, until the first-squad question is answered", () => {
    const squads = [
      squad("one", [
        squadMember(ALICE, "2026-10-05T00:00:00.000Z"),
        squadMember(BOB, "2026-10-06T00:00:00.000Z"),
      ]),
    ];
    const modes = (overrides: Partial<ReceptionSettings>) =>
      squadMembers(
        squads,
        SELF,
        reception({ [memberReceptionKey("one", ALICE)]: "auto" }, overrides),
        NOW,
        false,
      ).map((member) => member.mode);

    expect(modes({ receptionDefault: null })).toEqual(["ask", "ask"]);
    expect(modes({ receptionDefault: "ask" })).toEqual(["auto", "ask"]);
    expect(modes({ receptionDefault: "auto" })).toEqual(["auto", "auto"]);
  });

  it("asks about a member who joined a stranger's squad after the user, and proposes their skin instead of installing it", () => {
    const squads = [
      squad("one", [
        squadMember(ALICE, "2026-10-05T00:00:00.000Z"),
        squadMember(BOB, "2026-10-06T00:00:00.000Z"),
      ]),
    ];
    const members = squadMembers(
      squads,
      SELF,
      reception(
        { [memberReceptionKey("one", ALICE)]: "auto" },
        { receptionDefault: "auto", askOnlySquads: ["one"] },
      ),
      NOW,
      false,
    );
    expect(members.map((member) => member.mode)).toEqual(["auto", "ask"]);

    const bob = members.filter((member) => member.memberId === BOB);
    const plan = planReconciliation({
      profileId: createProfileId("p"),
      members: bob,
      offers: squadOffers(bob),
      activeSkins: new Map(),
      records: [],
      verdicts: receiverVerdicts(
        friendSkinHeroes(squadOffers(bob), []),
        [],
        [],
        new Map([listed(`${BOB}-skin`)]),
        true,
      ),
      allowNsfw: false,
      gameRunning: false,
      launching: false,
      keepOwnSkinHeroes: new Set(),
      dismissed: new Set(),
      accepted: new Map(),
      downloadAhead: new Set(),
    });
    expect(plan.map((action) => action.kind)).toEqual(["propose"]);
  });

  it("counts members the server saw in the last three minutes as online", () => {
    const squads = [
      squad("one", [
        squadMember(ALICE, "2026-10-01T00:00:00.000Z", {
          lastSeenAt: minutesAgo(1),
        }),
        squadMember(BOB, "2026-10-02T00:00:00.000Z", {
          lastSeenAt: minutesAgo(10),
        }),
        squadMember(CAROL, "2026-10-03T00:00:00.000Z", { lastSeenAt: null }),
        squadMember(SELF, "2026-10-04T00:00:00.000Z"),
      ]),
      squad("two", [
        squadMember(CAROL, "2026-10-03T00:00:00.000Z", {
          lastSeenAt: minutesAgo(2),
        }),
      ]),
      squad("three", [
        squadMember("76561198000000004", "2026-10-05T00:00:00.000Z"),
        squadMember("76561198000000005", "2026-10-06T00:00:00.000Z", {
          lastSeenAt: null,
        }),
      ]),
    ];
    const online = (onlyWhenOnline: boolean) =>
      squadMembers(
        squads,
        SELF,
        reception({}, { onlyWhenOnline }),
        NOW,
        false,
      ).map((member) => member.online);

    expect(online(true)).toEqual([true, false, true, true, false]);
    expect(online(false)).toEqual([true, true, true, true, true]);
  });

  it("reads tiers of each member's mains only, and none from older servers", () => {
    const priorities = squadMembers(
      [
        squad("one", [
          squadMember(ALICE, "2026-10-01T00:00:00.000Z", {
            mains: ["Haze", "Wraith"],
            mainPriorities: { Haze: "top", Abrams: "high" },
          }),
          squadMember(BOB, "2026-10-02T00:00:00.000Z", {
            mains: ["Haze"],
            mainPriorities: null,
          }),
          squadMember(CAROL, "2026-10-03T00:00:00.000Z"),
        ]),
      ],
      SELF,
      reception(),
      NOW,
      false,
    ).map((member) => member.priorities);

    expect(priorities).toEqual([{ Haze: "top" }, undefined, undefined]);
  });
});

describe("receptionSignature", () => {
  it("ignores a friend's last-seen heartbeat but not their coming online", () => {
    const signature = (lastSeenAt: string) =>
      receptionSignature(
        [
          squad("one", [
            squadMember(ALICE, "2026-10-01T00:00:00.000Z", { lastSeenAt }),
          ]),
        ],
        NOW,
      );
    const offline = signature(minutesAgo(10));

    expect(signature(minutesAgo(9))).toBe(offline);
    expect(signature(minutesAgo(1))).not.toBe(offline);
  });

  it("changes when a friend republishes, stops sharing or leaves", () => {
    const signature = (members: SquadMember[]) =>
      receptionSignature([squad("one", members)], NOW);
    const alice = squadMember(ALICE, "2026-10-01T00:00:00.000Z");
    const bob = squadMember(BOB, "2026-10-02T00:00:00.000Z");
    const before = signature([alice, bob]);
    const republished = squadMember(ALICE, "2026-10-01T00:00:00.000Z", {
      loadout: { ...loadout("Haze", `${ALICE}-skin`), revision: 4 },
    });

    expect(signature([republished, bob])).not.toBe(before);
    expect(signature([{ ...alice, sharesSkins: false }, bob])).not.toBe(before);
    expect(signature([bob])).not.toBe(before);
  });
});

const library = (
  remoteId: string,
  overrides: Partial<HeroSelectableMod> = {},
): HeroSelectableMod => ({
  remoteId,
  name: "Some Cosmetic",
  hero: "Haze",
  category: ModCategory.SKINS,
  status: ModStatus.Downloaded,
  ...overrides,
});

const listed = (
  remoteId: string,
  overrides: Partial<CatalogEntry> = {},
): [string, CatalogEntry] => [
  remoteId,
  {
    remoteId,
    name: "Some Cosmetic",
    hero: "Haze",
    category: ModCategory.SKINS,
    isNSFW: false,
    downloadable: true,
    ...overrides,
  },
];

const files = (...names: string[]) => names.map((name) => ({ name }));

describe("downloadAheadMembers", () => {
  const squads = [
    squad("mine", [
      squadMember(SELF, "2026-10-01T00:00:00.000Z"),
      squadMember(ALICE, "2026-10-02T00:00:00.000Z"),
      squadMember(BOB, "2026-10-03T00:00:00.000Z"),
    ]),
    squad("stranger", [
      squadMember(BOB, "2026-10-04T00:00:00.000Z"),
      squadMember(CAROL, "2026-10-05T00:00:00.000Z"),
    ]),
  ];
  const ahead = (
    memberReception: Record<string, ReceptionMode>,
    overrides: Partial<ReceptionSettings>,
  ) => [
    ...downloadAheadMembers(
      squads,
      SELF,
      reception(memberReception, overrides),
    ),
  ];

  it("downloads nothing before the first-squad question is answered", () => {
    expect(
      ahead(
        { [memberReceptionKey("mine", ALICE)]: "ask" },
        {
          receptionDefault: null,
        },
      ),
    ).toEqual([]);
  });

  it("leaves out members of a squad joined through a stranger's invite until the user chooses for them there", () => {
    expect(ahead({}, { askOnlySquads: ["stranger"] })).toEqual([ALICE]);
    expect(
      ahead(
        { [memberReceptionKey("stranger", CAROL)]: "ask" },
        { askOnlySquads: ["stranger"] },
      ),
    ).toEqual([ALICE, CAROL]);
  });
});

describe("receiverVerdicts", () => {
  it("judges every friend skin by the receiver's own library and catalog", () => {
    const verdicts = receiverVerdicts(
      new Map([
        ["relabelled", "Haze"],
        ["catalog-only", "Haze"],
        ["nsfw", "Haze"],
        ["disabled", "Haze"],
        ["unlisted", "Haze"],
      ]),
      ["mine"],
      [
        library("relabelled", { heroOverride: "Wraith" }),
        library("unlisted", { status: ModStatus.Installed }),
        library("mine", { status: ModStatus.Installed }),
      ],
      new Map([
        listed("relabelled"),
        listed("catalog-only"),
        listed("nsfw", { isNSFW: true }),
        listed("disabled", { downloadable: false }),
      ]),
      true,
    );

    expect(Object.fromEntries(verdicts)).toEqual({
      mine: {
        inCatalog: false,
        skinForHero: false,
        nsfw: undefined,
        policyBlocked: false,
        installed: true,
        downloaded: true,
      },
      relabelled: {
        inCatalog: true,
        skinForHero: false,
        nsfw: false,
        policyBlocked: false,
        installed: false,
        downloaded: true,
      },
      "catalog-only": {
        inCatalog: true,
        skinForHero: true,
        nsfw: false,
        policyBlocked: false,
        installed: false,
        downloaded: false,
      },
      nsfw: {
        inCatalog: true,
        skinForHero: true,
        nsfw: true,
        policyBlocked: false,
        installed: false,
        downloaded: false,
      },
      disabled: {
        inCatalog: true,
        skinForHero: true,
        nsfw: false,
        policyBlocked: true,
        installed: false,
        downloaded: false,
      },
      unlisted: {
        inCatalog: false,
        skinForHero: true,
        nsfw: undefined,
        policyBlocked: false,
        installed: true,
        downloaded: true,
      },
    });
  });
});

describe("NSFW friend skins", () => {
  const skinActions = (settings: {
    allowNsfwFromSquads: boolean;
    hideNSFW: boolean;
  }) => {
    const members = squadMembers(
      [
        squad("one", [
          squadMember(ALICE, "2026-10-05T00:00:00.000Z", {
            loadout: {
              ...loadout("Haze", "nsfw"),
              loadout: {
                version: "1",
                heroes: [
                  {
                    heroKey: "Haze",
                    mods: [
                      { remoteId: "nsfw", submissionType: "mod" },
                      { remoteId: "unlisted", submissionType: "mod" },
                    ],
                  },
                ],
              },
            },
          }),
        ]),
      ],
      SELF,
      reception({ [memberReceptionKey("one", ALICE)]: "auto" }),
      NOW,
      false,
    );
    const verdicts = receiverVerdicts(
      friendSkinHeroes(squadOffers(members), []),
      [],
      [library("unlisted")],
      new Map([listed("nsfw", { isNSFW: true })]),
      true,
    );
    return planReconciliation({
      profileId: createProfileId("p"),
      members,
      offers: squadOffers(members),
      activeSkins: new Map(),
      records: [],
      verdicts,
      allowNsfw: selectAllowNsfwFromSquads({
        allowNsfwFromSquads: settings.allowNsfwFromSquads,
        nsfwSettings: { hideNSFW: settings.hideNSFW },
      }),
      gameRunning: false,
      launching: false,
      keepOwnSkinHeroes: new Set(),
      dismissed: new Set(),
      accepted: new Map(),
      downloadAhead: new Set(),
    }).map(
      (action) => `${action.kind}:${"reason" in action ? action.reason : ""}`,
    );
  };

  it("blocks an NSFW skin unless squads are allowed it and the app shows NSFW", () => {
    const blocked = ["skip:nsfw-blocked", "skip:not-in-catalog"];
    for (const settings of [
      { allowNsfwFromSquads: false, hideNSFW: false },
      { allowNsfwFromSquads: false, hideNSFW: true },
      { allowNsfwFromSquads: true, hideNSFW: true },
    ]) {
      expect(skinActions(settings).sort()).toEqual(blocked.sort());
    }
    expect(
      skinActions({ allowNsfwFromSquads: true, hideNSFW: false }),
    ).toContain("download:");
  });
});

describe("staleDismissals", () => {
  const publishing = (
    memberId: string,
    remoteId: string | null,
  ): SquadMemberState => ({
    memberId,
    mode: "auto",
    published: remoteId ? loadout("Haze", remoteId) : null,
    online: true,
  });

  it("forgets a dismissal once its member publishes something else for the hero", () => {
    const dismissed = [
      dismissedKey(ALICE, "Haze", "old"),
      dismissedKey(ALICE, "Haze", "current"),
      dismissedKey(BOB, "Haze", "old"),
      dismissedKey(SELF, "Haze", "old"),
    ];

    const members = [publishing(ALICE, "current"), publishing(BOB, null)];

    expect(staleDismissals(dismissed, members, squadOffers(members))).toEqual([
      dismissedKey(ALICE, "Haze", "old"),
    ]);
  });
});

describe("filesToDownload", () => {
  it.each([
    [
      "the friend's picks the catalog still has",
      files("a", "b", "c"),
      ["b", "gone"],
      files("b"),
    ],
    [
      "the only file when the picks are gone",
      files("new"),
      ["old"],
      files("new"),
    ],
    [
      "the only file when nothing was picked",
      files("a"),
      undefined,
      files("a"),
    ],
    [
      "nothing when choosing would need the user",
      files("a", "b"),
      ["gone"],
      [],
    ],
  ] satisfies [
    string,
    { name: string }[],
    string[] | undefined,
    { name: string }[],
  ][])("downloads %s", (_, downloads, picked, expected) => {
    expect(filesToDownload(downloads, picked)).toEqual(expected);
  });
});

describe("outdatedRecords", () => {
  const A = createProfileId("profile-a");
  const record = (
    placedRemoteId: string,
    overrides: Partial<ProvenanceRecord> = {},
  ): ProvenanceRecord => ({
    profileId: A,
    heroKey: "Haze",
    memberId: ALICE,
    placedRemoteId,
    displacedRemoteIds: ["mine"],
    state: "settled",
    ...overrides,
  });

  it("releases skins the user turned off or deleted and drops records of deleted profiles", () => {
    const records = [
      record("turned-off"),
      record("deleted"),
      record("on"),
      record("updating"),
      record("mid-swap", { state: "pending" }),
      record("gone-profile", { profileId: createProfileId("deleted") }),
    ];
    const mods = [
      { remoteId: "turned-off", status: ModStatus.Downloaded },
      { remoteId: "on", status: ModStatus.Installed },
      { remoteId: "updating", status: ModStatus.Downloading },
      { remoteId: "mid-swap", status: ModStatus.Downloaded },
    ];

    expect(outdatedRecords(records, { [A]: { mods } })).toEqual({
      released: [record("turned-off"), record("deleted")],
      orphaned: [
        record("gone-profile", { profileId: createProfileId("deleted") }),
      ],
    });
  });
});

describe("friendSkinsToInstall", () => {
  const A = createProfileId("profile-a");
  const record = (
    heroKey: string,
    placedRemoteId: string,
    displacedRemoteIds: string[],
  ): ProvenanceRecord => ({
    profileId: A,
    heroKey,
    memberId: ALICE,
    placedRemoteId,
    displacedRemoteIds,
    state: "settled",
  });
  const install = (
    heroKey: string,
    remoteId: string,
    uninstall: string[],
  ): InstallAction => ({
    kind: "install",
    mod: {
      remoteId,
      submissionType: "mod",
      selectedVpks: [{ archive: "a.zip", path: `${remoteId}.vpk` }],
    },
    record: record(heroKey, remoteId, uninstall),
    uninstall,
  });

  it("picks files by the friend's copy only for friend skins, never for the user's own skins", () => {
    const friendSkin = install("Haze", "friend", ["own-haze"]);
    const plan: ReconciliationPlan = [
      friendSkin,
      install("Wraith", "own-haze", []),
      install("Mina", "displaced-earlier", []),
      {
        kind: "restore",
        record: record("Seven", "gone", ["restored"]),
        uninstall: ["gone"],
        reinstall: ["restored"],
      },
      install("Abrams", "restored", []),
    ];

    expect([
      ...friendSkinsToInstall(plan, [
        record("Mina", "placed", ["displaced-earlier"]),
      ]),
    ]).toEqual([["friend", friendSkin.mod]]);
  });
});

describe("isSettling", () => {
  it.each([
    [ModStatus.Extracting, [], false],
    [ModStatus.Downloading, [], false],
    [ModStatus.Paused, [], false],
    [ModStatus.Extracting, ["pak01_dir.vpk"], true],
    [ModStatus.Downloading, ["pak01_dir.vpk"], true],
    [ModStatus.Installing, [], true],
    [ModStatus.Removing, [], true],
    [ModStatus.Installed, ["pak01_dir.vpk"], false],
  ])(
    "a %p mod with VPKs %p is settling: %p",
    (status, installedVpks, settling) => {
      expect(isSettling({ status, installedVpks })).toBe(settling);
    },
  );
});

describe("a catalog before its first full sync", () => {
  const PROFILE = createProfileId("p");
  const aliceOffers = (remoteId: string) =>
    squadMembers(
      [
        squad("one", [
          squadMember(ALICE, "2026-10-05T00:00:00.000Z", {
            loadout: loadout("Haze", remoteId),
          }),
        ]),
      ],
      SELF,
      reception({ [memberReceptionKey("one", ALICE)]: "auto" }),
      NOW,
      false,
    );
  const placed: ProvenanceRecord = {
    profileId: PROFILE,
    heroKey: "Haze",
    memberId: ALICE,
    placedRemoteId: "placed",
    displacedRemoteIds: ["mine"],
    state: "settled",
  };
  const plan = (
    members: SquadMemberState[],
    records: ProvenanceRecord[],
    localMods: HeroSelectableMod[],
    catalog: [string, CatalogEntry][],
    catalogComplete: boolean,
  ) => {
    const offers = squadOffers(members);
    return planReconciliation({
      profileId: PROFILE,
      members,
      offers,
      activeSkins: activeSkinsByHero(localMods),
      records,
      verdicts: receiverVerdicts(
        friendSkinHeroes(offers, records),
        records.flatMap((record) => record.displacedRemoteIds),
        localMods,
        new Map(catalog),
        catalogComplete,
      ),
      allowNsfw: false,
      gameRunning: false,
      launching: false,
      keepOwnSkinHeroes: new Set(),
      dismissed: new Set(),
      accepted: new Map(),
      downloadAhead: new Set(),
    });
  };
  const placedOnHaze = [
    library("placed", { status: ModStatus.Installed }),
    library("mine"),
  ];

  it("downloads and installs a friend skin the catalog already lists", () => {
    const actions = plan(
      aliceOffers("listed"),
      [],
      [],
      [listed("listed")],
      false,
    );

    expect(actions.map((action) => action.kind)).toEqual([
      "download",
      "install",
    ]);
  });

  it("keeps an installed friend skin the catalog does not list yet, and skips nothing", () => {
    expect(
      plan(aliceOffers("placed"), [placed], placedOnHaze, [], false),
    ).toEqual([]);
  });

  it("neither places nor skips a friend skin the catalog does not list yet", () => {
    expect(plan(aliceOffers("absent"), [], [], [], false)).toEqual([]);
  });

  it("still restores a friend skin the friend no longer offers", () => {
    expect(
      plan(aliceOffers("other"), [placed], placedOnHaze, [], false).map(
        (action) => action.kind,
      ),
    ).toEqual(["restore"]);
  });

  it("takes an unlisted friend skin back off once a full sync proves it gone", () => {
    expect(
      plan(aliceOffers("placed"), [placed], placedOnHaze, [], true),
    ).toEqual([
      {
        kind: "restore",
        record: placed,
        uninstall: ["placed"],
        reinstall: ["mine"],
      },
      {
        kind: "skip",
        heroKey: "Haze",
        memberId: ALICE,
        remoteId: "placed",
        reason: "not-in-catalog",
      },
    ]);
  });
});
