import { db, SquadRepository } from "@deadlock-mods/database";
import {
  DMM_SQUADS_SYNC_PREFIX,
  incomingFriendInvitationsResponseSchema,
  lookupUsersInputSchema,
  lookupUsersResponseSchema,
  ownLoadoutSchema,
  ownProfileSchema,
  publishLoadoutInputSchema,
  setPickUsesInputSchema,
  squadsResponseSchema,
  SYNC_ROUTES,
  updateProfileInputSchema,
  updateStatusInputSchema,
} from "@deadlock-mods/shared";
import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { createRateLimitMiddleware, protectedProcedure } from "../../lib/orpc";
import { toFriendsSquad, toOwnLoadout } from "../../lib/squads/friends-squad";
import { requireSquadCaller } from "../../lib/squads/squad-caller";

const squads = new SquadRepository(db);

const route = (path: string): `/${string}` =>
  `${DMM_SQUADS_SYNC_PREFIX}${path}`;
const squadRoute = (suffix: string): `/${string}` =>
  route(`${SYNC_ROUTES.squads}/{squadId}${suffix}`);

const noContent = z.null();
const squadIdParam = z.object({ squadId: z.string().min(1).max(64) });

const profileRateLimit = createRateLimitMiddleware({
  maxRequests: 20,
  windowSeconds: 600,
});
const statusRateLimit = createRateLimitMiddleware({
  maxRequests: 12,
  windowSeconds: 60,
});
/** The desktop publishes at most every 5 seconds while skins change. */
const loadoutRateLimit = createRateLimitMiddleware({
  maxRequests: 60,
  windowSeconds: 600,
});

/**
 * The self-hosted sync API, answered for the caller's friends: the desktop talks to it
 * through the same `SYNC_ROUTES`. Squad management, invites and picks are not offered.
 */
export const squadsSyncRouter = {
  getSquadsSyncProfile: protectedProcedure
    .route({ method: "GET", path: route(SYNC_ROUTES.me) })
    .output(ownProfileSchema)
    .handler(async ({ context }) => {
      const caller = await requireSquadCaller(squads, context.session.user.id);
      const profile = await squads.findProfile(caller.userId);
      return { discoverable: profile?.discoverable ?? false };
    }),

  updateSquadsSyncProfile: protectedProcedure
    .use(profileRateLimit)
    .route({ method: "PUT", path: route(SYNC_ROUTES.me) })
    .input(updateProfileInputSchema)
    .output(noContent)
    .handler(async ({ input, context }) => {
      const caller = await requireSquadCaller(squads, context.session.user.id);
      const mains = input.mains && [...new Set(input.mains)];
      await squads.updateProfile(caller.userId, {
        ...(input.displayName !== undefined && {
          displayName: input.displayName,
        }),
        ...(input.discoverable !== undefined && {
          discoverable: input.discoverable,
        }),
        ...(mains !== undefined && {
          mains: mains.length > 0 ? mains : null,
        }),
        ...(input.mainPriorities !== undefined && {
          mainPriorities: input.mainPriorities,
        }),
      });
      return null;
    }),

  updateSquadsSyncStatus: protectedProcedure
    .use(statusRateLimit)
    .route({ method: "PUT", path: route(SYNC_ROUTES.myStatus) })
    .input(updateStatusInputSchema)
    .output(noContent)
    .handler(async ({ input, context }) => {
      const caller = await requireSquadCaller(squads, context.session.user.id);
      const now = new Date();
      const coPlayers = input.inGame
        ? (input.coPlayers ?? []).filter(
            (steamId) => steamId !== caller.steamId,
          )
        : [];
      await squads.setStatus(caller.userId, {
        inGameAt: input.inGame ? now : null,
        activity: input.inGame ? (input.activity ?? null) : null,
        coPlayers: coPlayers.length > 0 ? coPlayers : null,
        coPlayersAt: coPlayers.length > 0 ? now : null,
      });
      return null;
    }),

  publishSquadsSyncLoadout: protectedProcedure
    .use(loadoutRateLimit)
    .route({ method: "PUT", path: route(SYNC_ROUTES.loadout) })
    .input(publishLoadoutInputSchema)
    .output(ownLoadoutSchema)
    .handler(async ({ input, context }) => {
      const caller = await requireSquadCaller(squads, context.session.user.id);
      const row = await squads.publishLoadout(
        caller.userId,
        input.loadout,
        new Date(),
      );
      return (
        toOwnLoadout(row) ?? {
          revision: row.loadoutRevision,
          updatedAt: new Date().toISOString(),
          loadout: input.loadout,
        }
      );
    }),

  listSquadsSyncSquads: protectedProcedure
    .route({ method: "GET", path: route(SYNC_ROUTES.squads) })
    .output(squadsResponseSchema)
    .handler(async ({ context }) => {
      const caller = await requireSquadCaller(squads, context.session.user.id);
      const now = new Date();
      await squads.touch(caller.userId, now);
      const [self, profile, friends] = await Promise.all([
        squads.findUser(caller.userId),
        squads.findProfile(caller.userId),
        squads.listFriends(caller.userId),
      ]);
      if (!self) throw new ORPCError("UNAUTHORIZED");
      return [
        toFriendsSquad(
          {
            ...caller,
            name: self.name,
            image: self.image,
            profile,
            since: self.createdAt,
          },
          friends,
          now,
        ),
      ];
    }),

  setSquadsSyncSharesSkins: protectedProcedure
    .use(profileRateLimit)
    .route({ method: "PATCH", path: squadRoute("/me") })
    .input(squadIdParam.extend({ sharesSkins: z.boolean() }))
    .output(noContent)
    .handler(async ({ input, context }) => {
      const caller = await requireSquadCaller(squads, context.session.user.id);
      await squads.updateProfile(caller.userId, {
        sharesSkins: input.sharesSkins,
      });
      return null;
    }),

  /** Friends have no squad picks; accepted so the desktop's report does not fail. */
  setSquadsSyncPickUses: protectedProcedure
    .route({ method: "PUT", path: squadRoute("/picks/uses") })
    .input(squadIdParam.merge(setPickUsesInputSchema))
    .output(noContent)
    .handler(() => null),

  /** Friend requests replace squad invitations on the DMM backend. */
  listSquadsSyncInvitations: protectedProcedure
    .route({ method: "GET", path: route(SYNC_ROUTES.invitations) })
    .output(incomingFriendInvitationsResponseSchema)
    .handler(() => []),

  lookupSquadsSyncUsers: protectedProcedure
    .route({ method: "POST", path: route(SYNC_ROUTES.userLookup) })
    .input(lookupUsersInputSchema)
    .output(lookupUsersResponseSchema)
    .handler(async ({ input, context }) => {
      const squadUsers = await squads.findDiscoverable(
        context.session.user.id,
        input.steamIds,
      );
      return { squadUsers };
    }),
};
