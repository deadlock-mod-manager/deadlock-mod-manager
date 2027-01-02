import { writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { createArchive } from "./archive-fixtures";
import type { FixtureRoute } from "./fixture-server";
import {
  BULK_HYDRATION_FIELDS,
  BULK_UPDATE_FIELDS,
  catalogVpk,
} from "./gamebanana-fixtures";
import { heroSkinMods } from "./hero-skins-fixtures";
import { readPersistedDocument } from "./observations";
import { ALPHA, prepareInstalledProfiles } from "./profile-fixtures";
import type { CreatedWorld } from "./world";

type Json = z.infer<ReturnType<typeof z.json>>;

const DMM_FRIENDS_SQUAD_ID = "dmm-friends";
const SQUADS_PLAYER = {
  userId: "e2e-squads-user",
  steamId: "76561190000000001",
  name: "E2E Player",
};

type Person = { userId: string; steamId: string; name: string };
type FriendFixture = Person & {
  /** The friend's skin, a catalog mod named after its hero. */
  mod: { id: string; name: string; hero: string };
};
/** Plays on the user's team, so their skin goes on. */
export const TEAMMATE: FriendFixture = {
  userId: "e2e-teammate",
  steamId: "76561190000000002",
  name: "E2E Teammate",
  mod: { id: "930001", name: "E2E Haze Skin", hero: "Haze" },
};
/** In a match too, but not with the user, so their skin stays off. */
export const OPPONENT: FriendFixture = {
  userId: "e2e-opponent",
  steamId: "76561190000000003",
  name: "E2E Elsewhere",
  mod: { id: "930002", name: "E2E Infernus Skin", hero: "Infernus" },
};
export const OFFLINE_FRIEND: Person = {
  userId: "e2e-offline",
  steamId: "76561190000000004",
  name: "E2E Offline",
};
export const REQUESTER = {
  id: "friend_request_01jzz0e2e0000000000000000",
  userId: "e2e-requester",
  steamId: "76561190000000005",
  name: "E2E Requester",
};
export const INVITED: Person = {
  userId: "e2e-invited",
  steamId: "76561190000000006",
  name: "E2E Invited",
};

export const FRIENDS_API = {
  me: "/api/v3/friends/me",
  friends: "/api/v3/friends",
  requests: "/api/v3/friends/requests",
  accept: `/api/v3/friends/requests/${REQUESTER.id}/accept`,
  removeOpponent: `/api/v3/friends/${OPPONENT.userId}`,
  sharesMods: "/api/v3/friends/me/shares-mods",
  myMods: "/api/v3/friends/me/mods",
  friendMods: "/api/v3/friends/mods",
  invitedPersona: `/api/v2/steam/personas/${INVITED.steamId}`,
};
const SYNC = "/api/v2/squads-sync/v1";
export const SQUADS_SYNC_ROUTES = {
  me: `${SYNC}/me`,
  status: `${SYNC}/me/status`,
  loadout: `${SYNC}/loadout`,
  squads: `${SYNC}/squads`,
  invitations: `${SYNC}/invitations`,
  lookup: `${SYNC}/users/lookup`,
  pickUses: `${SYNC}/squads/${DMM_FRIENDS_SQUAD_ID}/picks/uses`,
  sharesSkins: `${SYNC}/squads/${DMM_FRIENDS_SQUAD_ID}/me`,
};

/** In the teammate's list, but not in the catalog. */
const UNLISTED_MOD_ID = "930099";

// After the outdated-mod cutoff, so no card is badged as outdated.
const timestamp = 1_793_000_000;
const SINCE = "2026-11-01T12:00:00.000Z";

const json = (
  method: string,
  routePath: string,
  body: Json,
  extra: Partial<FixtureRoute> = {},
): FixtureRoute => ({
  method,
  path: routePath,
  status: 200,
  body: JSON.stringify(body),
  ...extra,
});
const noContent = (method: string, routePath: string): FixtureRoute => ({
  method,
  path: routePath,
  status: 204,
  body: "",
});
const indexPage = <T extends Json>(records: T[]) => ({
  _aMetadata: {
    _nRecordCount: records.length,
    _nPerpage: 50,
    _bIsComplete: true,
  },
  _aRecords: records,
});

const friend = (
  person: Person,
  presence: { online: boolean; inGame: boolean; playingWithMe: boolean },
) => ({
  userId: person.userId,
  steamId: person.steamId,
  name: person.name,
  avatarUrl: null,
  ...presence,
  activity: presence.inGame ? { phase: "match", heroKey: null } : null,
  since: SINCE,
});

const FRIENDS = [
  friend(TEAMMATE, { online: true, inGame: true, playingWithMe: true }),
  friend(OPPONENT, { online: true, inGame: true, playingWithMe: false }),
  friend(OFFLINE_FRIEND, {
    online: false,
    inGame: false,
    playingWithMe: false,
  }),
];
const ACCEPTED = friend(REQUESTER, {
  online: true,
  inGame: false,
  playingWithMe: false,
});

const friends = (list: ReturnType<typeof friend>[]) => ({ friends: list });

const friendsMe = (sharesMods: boolean) => ({
  userId: SQUADS_PLAYER.userId,
  steamId: SQUADS_PLAYER.steamId,
  discordId: null,
  discordUsername: null,
  searchable: false,
  displayName: null,
  sharesMods,
});

/** The friends panel's view of the DMM API, which moves on as the user answers. */
const friendRoutes = (): FixtureRoute[] => {
  const removed = { method: "DELETE", path: FRIENDS_API.removeOpponent };
  const accepted = { method: "POST", path: FRIENDS_API.accept };
  const sent = { method: "POST", path: FRIENDS_API.requests };
  return [
    json("GET", FRIENDS_API.me, friendsMe(false)),
    json("GET", FRIENDS_API.friendMods, { friends: [] }),
    json("GET", FRIENDS_API.invitedPersona, null),
    json("GET", "/api/v2/account/links", {
      userId: SQUADS_PLAYER.userId,
      links: [{ provider: "steam", accountId: SQUADS_PLAYER.steamId }],
    }),
    json("GET", `/api/v2/steam/personas/${SQUADS_PLAYER.steamId}`, null),
    // The server answers with the first route that matches.
    json(
      "GET",
      FRIENDS_API.friends,
      friends(
        [...FRIENDS, ACCEPTED].filter((f) => f.userId !== OPPONENT.userId),
      ),
      { after: removed },
    ),
    json("GET", FRIENDS_API.friends, friends([...FRIENDS, ACCEPTED]), {
      after: accepted,
    }),
    json("GET", FRIENDS_API.friends, friends(FRIENDS)),
    json(
      "GET",
      FRIENDS_API.requests,
      {
        incoming: [],
        outgoing: [
          {
            id: "friend_request_01jzz0e2e0000000000000001",
            userId: INVITED.userId,
            name: INVITED.name,
            avatarUrl: null,
            createdAt: SINCE,
          },
        ],
      },
      { after: sent },
    ),
    json(
      "GET",
      FRIENDS_API.requests,
      { incoming: [], outgoing: [] },
      { after: accepted },
    ),
    json("GET", FRIENDS_API.requests, {
      incoming: [
        {
          id: REQUESTER.id,
          userId: REQUESTER.userId,
          name: REQUESTER.name,
          avatarUrl: null,
          createdAt: SINCE,
        },
      ],
      outgoing: [],
    }),
    json("POST", FRIENDS_API.accept, { success: true }),
    json("DELETE", FRIENDS_API.removeOpponent, { success: true }),
    json(
      "POST",
      FRIENDS_API.requests,
      { result: "sent" },
      { captureBody: true },
    ),
  ];
};

const member = (
  person: FriendFixture,
  playingWithMe: boolean,
  now: string,
) => ({
  steamId: person.steamId,
  userId: person.userId,
  sharesSkins: true,
  joinedAt: SINCE,
  loadout: {
    revision: 1,
    updatedAt: SINCE,
    loadout: {
      version: "1",
      heroes: [
        {
          heroKey: person.mod.hero,
          mods: [{ remoteId: person.mod.id, submissionType: "mod" }],
        },
      ],
    },
  },
  lastSeenAt: now,
  displayName: person.name,
  mains: [person.mod.hero],
  mainPriorities: null,
  inGame: true,
  activity: { phase: "match", heroKey: null },
  playingWithMe,
});

/** The DMM API's Squads routes, answering with the user's friends as one squad. */
const squadsRoutes = (): FixtureRoute[] => {
  const now = new Date().toISOString();
  return [
    ...[SQUADS_PLAYER, TEAMMATE, OPPONENT].map(({ steamId }) =>
      json("GET", `/api/v2/steam/personas/${steamId}`, null),
    ),
    json("GET", SQUADS_SYNC_ROUTES.squads, [
      {
        id: DMM_FRIENDS_SQUAD_ID,
        name: "Friends",
        ownerSteamId: SQUADS_PLAYER.steamId,
        expiresAt: null,
        createdAt: SINCE,
        members: [
          {
            steamId: SQUADS_PLAYER.steamId,
            sharesSkins: true,
            joinedAt: SINCE,
            loadout: null,
            lastSeenAt: now,
            displayName: SQUADS_PLAYER.name,
            mains: null,
            mainPriorities: null,
            inGame: false,
            activity: null,
          },
          member(TEAMMATE, true, now),
          member(OPPONENT, false, now),
        ],
        picks: [],
      },
    ]),
    json("GET", SQUADS_SYNC_ROUTES.me, { discoverable: false }),
    noContent("PUT", SQUADS_SYNC_ROUTES.me),
    noContent("PUT", SQUADS_SYNC_ROUTES.status),
    json("GET", SQUADS_SYNC_ROUTES.invitations, []),
    json("POST", SQUADS_SYNC_ROUTES.lookup, { squadUsers: [] }),
    noContent("PUT", SQUADS_SYNC_ROUTES.pickUses),
    {
      ...noContent("PATCH", SQUADS_SYNC_ROUTES.sharesSkins),
      captureBody: true,
    },
    {
      method: "PUT",
      path: SQUADS_SYNC_ROUTES.loadout,
      status: 200,
      body: "",
      captureBody: true,
      echoBodyOf: {
        method: "PUT",
        path: SQUADS_SYNC_ROUTES.loadout,
        select: (body) =>
          JSON.stringify({
            revision: 1,
            updatedAt: now,
            loadout: z.object({ loadout: z.json() }).parse(JSON.parse(body))
              .loadout,
          }),
      },
    },
  ];
};

/** Both friends' skins in the catalog, so only the reception decides which one comes down. */
const catalogRoutes = async () => {
  const mods = [TEAMMATE.mod, OPPONENT.mod];
  const archives = new Map<string, Buffer>();
  for (const mod of mods) {
    archives.set(
      mod.id,
      await createArchive({ [`${mod.id}.vpk`]: catalogVpk(mod.name) }),
    );
  }
  const archiveOf = (id: string) => {
    const archive = archives.get(id);
    if (!archive) throw new Error(`No archive for ${id}`);
    return archive;
  };
  return (origin: string): FixtureRoute[] => {
    const profiles = mods.map((mod) => ({
      _idRow: Number(mod.id),
      _sModelName: "Mod",
      _sName: mod.name,
      _sProfileUrl: `https://gamebanana.com/mods/${mod.id}`,
      _tsDateAdded: timestamp,
      _tsDateModified: timestamp,
      _bHasFiles: true,
      _sText: "Synthetic Squads fixture",
      _aSubmitter: { _sName: "E2E Author" },
      _aRootCategory: { _sName: "Skins" },
      _aCategory: { _sName: "Skins" },
      _aFiles: [
        {
          _idRow: Number(mod.id),
          _sFile: `${mod.id}.zip`,
          _nFilesize: archiveOf(mod.id).length,
          _sDownloadUrl: `${origin}/dl/${mod.id}`,
          _tsDateAdded: timestamp,
        },
      ],
    }));
    return [
      json("GET", "/apiv11/Mod/Index", indexPage(profiles)),
      json(
        "GET",
        "/Core/Item/Data",
        profiles.map(({ _sName: name, _aFiles: files, _sText: text }) => [
          name,
          0,
          "Skins",
          "Skins",
          text,
          text,
          files,
        ]),
        { query: { "fields[]": BULK_HYDRATION_FIELDS } },
      ),
      json("GET", "/apiv11/Util/Fileservers", { _aRecords: [] }),
      ...profiles.flatMap((profile) => [
        json("GET", `/apiv11/Mod/${profile._idRow}/ProfilePage`, profile),
        json("GET", `/apiv11/Mod/${profile._idRow}/Updates`, indexPage([])),
        json("GET", `/api/v2/reports/mod/${profile._idRow}/counts`, {
          total: 0,
          open: 0,
          resolved: 0,
          dismissed: 0,
        }),
      ]),
      ...profiles.flatMap(({ _idRow: id, _aFiles: files }) => [
        json("GET", `/apiv11/Mod/${id}/DownloadPage`, { _aFiles: files }),
        json(
          "GET",
          "/Core/Item/Data",
          [`https://gamebanana.com/mods/${id}`, timestamp, files],
          { query: { "itemid[]": String(id), "fields[]": BULK_UPDATE_FIELDS } },
        ),
      ]),
      // Only the teammate's skin may come down; a request for the other one fails the run.
      {
        method: "GET",
        path: `/dl/${TEAMMATE.mod.id}`,
        status: 200,
        body: archiveOf(TEAMMATE.mod.id),
      },
    ];
  };
};

/** What the app asks for any signed-in user. */
const signedInRoutes = (): FixtureRoute[] => [
  json("GET", "/api/auth/oauth2/userinfo", {
    sub: SQUADS_PLAYER.userId,
    name: SQUADS_PLAYER.name,
  }),
  json("GET", "/api/v2/profile-backups", []),
];

export const squadsFriendsRoutes = async () => () => [
  ...signedInRoutes(),
  ...friendRoutes(),
];

const sharing = (person: Person, remoteIds: string[]) => ({
  userId: person.userId,
  name: person.name,
  avatarUrl: null,
  remoteIds,
});

/** The teammate uses both catalog mods, the other friend one; the offline friend shares nothing. */
export const friendModsRoutes = async () => {
  const catalog = await catalogRoutes();
  return (origin: string): FixtureRoute[] => [
    ...signedInRoutes(),
    json("GET", FRIENDS_API.friendMods, {
      friends: [
        sharing(TEAMMATE, [TEAMMATE.mod.id, OPPONENT.mod.id, UNLISTED_MOD_ID]),
        sharing(OPPONENT, [OPPONENT.mod.id]),
      ],
    }),
    json("GET", FRIENDS_API.me, friendsMe(true), {
      after: { method: "PUT", path: FRIENDS_API.sharesMods },
    }),
    json("PUT", FRIENDS_API.sharesMods, friendsMe(true), { captureBody: true }),
    json("PUT", FRIENDS_API.myMods, { sharing: true }, { captureBody: true }),
    ...friendRoutes(),
    ...catalog(origin),
  ];
};

export const squadsReceptionRoutes = async () => {
  const catalog = await catalogRoutes();
  return (origin: string) => [
    ...signedInRoutes(),
    ...friendRoutes(),
    ...squadsRoutes(),
    ...catalog(origin),
  ];
};

/**
 * Signs the user in to DMM. Authentication is a prerequisite, not the
 * operation under test: the token belongs to this world's loopback server.
 */
const writeSignedInStore = async (
  world: CreatedWorld,
  state: Record<string, Json>,
) => {
  const persisted = z
    .object({ state: z.record(z.string(), z.json()), version: z.number() })
    .parse(await readPersistedDocument(world.directory));
  persisted.state = { ...persisted.state, ...state };
  await writeFile(
    path.join(world.configuration.roots.appData, "state.json"),
    JSON.stringify({
      auth_token: JSON.stringify({
        accessToken: "e2e-squads-token",
        refreshToken: "",
        expiresAt: Date.now() + 86_400_000,
      }),
      "local-config": JSON.stringify(persisted),
    }),
  );
};

export const prepareSquadsFriendsWorld = (world: CreatedWorld) =>
  writeSignedInStore(world, {
    mainHeroes: ["Haze", "Mo & Krill"],
    foundry3dPreviewEnabled: false,
  });

/** Squads on, with the DMM account as the server and friends' skins taken without asking. */
export const prepareSquadsReceptionWorld = async (
  world: CreatedWorld,
  origin: string,
) => {
  const { talon } = heroSkinMods;
  await prepareInstalledProfiles(
    world,
    [{ profile: ALPHA, modIds: [talon.id] }],
    ALPHA.id,
  );
  const { state } = z
    .object({
      state: z.object({
        localMods: z.array(z.record(z.string(), z.json())),
        profiles: z.record(z.string(), z.record(z.string(), z.json())),
      }),
    })
    .parse(await readPersistedDocument(world.directory));
  const mods = state.localMods.map((mod) => ({
    ...mod,
    name: talon.name,
    hero: "Grey Talon",
    detectedHero: "Grey Talon",
  }));
  state.profiles[ALPHA.id] = { ...state.profiles[ALPHA.id], mods };
  await writeSignedInStore(world, {
    localMods: mods,
    profiles: state.profiles,
    mainHeroes: ["Grey Talon", "Mo & Krill"],
    mainPriorities: { "Grey Talon": "top" },
    foundry3dPreviewEnabled: false,
    experimentalFeatures: { squads: true },
    syncServerUrl: new URL(origin).origin,
    receptionDefault: "auto",
  });
};
