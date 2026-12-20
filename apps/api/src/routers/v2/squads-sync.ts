import {
  DMM_SQUADS_SYNC_PREFIX,
  incomingFriendInvitationsResponseSchema,
  lookupUsersInputSchema,
  lookupUsersResponseSchema,
  MAX_USER_LOOKUP_IDS,
  noContentResponseSchema,
  ownLoadoutSchema,
  ownProfileSchema,
  publishLoadoutInputSchema,
  setPickUsesInputSchema,
  squadIdParamSchema,
  squadsResponseSchema,
  SYNC_ROUTES,
  updateProfileInputSchema,
  updateSquadMembershipInputSchema,
  updateStatusInputSchema,
  USER_LOOKUP_WINDOW_MS,
} from "@deadlock-mods/shared";
import { ORPCError } from "@orpc/server";
import {
  createUserRateLimitMiddleware,
  protectedProcedure,
} from "../../lib/orpc";
import { checkDistinctLimit } from "../../lib/rate-limiter";
import { toFriendsSquad } from "../../services/squads/friends-squad";
import { squads } from "../../services/squads/repository";
import { loadFriendsView } from "../../services/squads/squad-caller";
import { squadProcedure } from "../../services/squads/squad-procedure";

const route = (path: string): `/${string}` =>
  `${DMM_SQUADS_SYNC_PREFIX}${path}`;

const profileRateLimit = createUserRateLimitMiddleware({
  maxRequests: 20,
  windowSeconds: 600,
});
const statusRateLimit = createUserRateLimitMiddleware({
  maxRequests: 12,
  windowSeconds: 60,
});
const loadoutRateLimit = createUserRateLimitMiddleware({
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
      const profile = await squads.findProfile(context.session.user.id);
      return { discoverable: profile?.discoverable ?? false };
    }),

  updateSquadsSyncProfile: protectedProcedure
    .use(profileRateLimit)
    .route({ method: "PUT", path: route(SYNC_ROUTES.me) })
    .input(updateProfileInputSchema)
    .output(noContentResponseSchema)
    .handler(async ({ input, context }) => {
      await squads.updateProfile(context.session.user.id, input);
      return null;
    }),

  /** Anyone signed in reports presence; teammates are Steam IDs, so they count only from a caller with Steam. */
  updateSquadsSyncStatus: protectedProcedure
    .use(statusRateLimit)
    .route({ method: "PUT", path: route(SYNC_ROUTES.myStatus) })
    .input(updateStatusInputSchema)
    .output(noContentResponseSchema)
    .handler(async ({ input, context }) => {
      const userId = context.session.user.id;
      const now = new Date();
      const coPlayers = input.inGame ? (input.coPlayers ?? null) : null;
      await squads.setStatus(
        userId,
        {
          inGameAt: input.inGame ? now : null,
          activity: input.inGame ? (input.activity ?? null) : null,
          coPlayers,
          coPlayersAt: coPlayers ? now : null,
        },
        now,
      );
      return null;
    }),

  publishSquadsSyncLoadout: squadProcedure
    .use(loadoutRateLimit)
    .route({ method: "PUT", path: route(SYNC_ROUTES.loadout) })
    .input(publishLoadoutInputSchema)
    .output(ownLoadoutSchema)
    .handler(async ({ input, context: { squadCaller } }) => {
      const { revision, updatedAt } = await squads.publishLoadout(
        squadCaller.userId,
        input.loadout,
        new Date(),
      );
      return {
        revision,
        updatedAt: updatedAt.toISOString(),
        loadout: input.loadout,
      };
    }),

  listSquadsSyncSquads: squadProcedure
    .route({ method: "GET", path: route(SYNC_ROUTES.squads) })
    .output(squadsResponseSchema)
    .handler(async ({ context: { squadCaller, session } }) => {
      const { profile, friends, now } = await loadFriendsView(
        squads,
        squadCaller.userId,
      );
      const name = session.user.name ?? squadCaller.steamId;
      return [toFriendsSquad({ ...squadCaller, name, profile }, friends, now)];
    }),

  setSquadsSyncSharesSkins: squadProcedure
    .use(profileRateLimit)
    .route({ method: "PATCH", path: route(SYNC_ROUTES.squadMe) })
    .input(squadIdParamSchema.merge(updateSquadMembershipInputSchema))
    .output(noContentResponseSchema)
    .handler(async ({ input, context: { squadCaller } }) => {
      await squads.updateProfile(squadCaller.userId, {
        sharesSkins: input.sharesSkins,
      });
      return null;
    }),

  /** Friends have no squad picks; accepted so the desktop's report does not fail. */
  setSquadsSyncPickUses: protectedProcedure
    .route({ method: "PUT", path: route(SYNC_ROUTES.squadPickUses) })
    .input(squadIdParamSchema.merge(setPickUsesInputSchema))
    .output(noContentResponseSchema)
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
      const userId = context.session.user.id;
      const admitted = await checkDistinctLimit(
        `squads.lookup:${userId}`,
        {
          maxDistinct: MAX_USER_LOOKUP_IDS,
          windowSeconds: USER_LOOKUP_WINDOW_MS / 1000,
        },
        input.steamIds,
      );
      if (!admitted) {
        throw new ORPCError("TOO_MANY_REQUESTS", {
          message: "Too many different Steam IDs looked up, try again later",
        });
      }
      return {
        squadUsers: await squads.findDiscoverable(userId, input.steamIds),
      };
    }),
};
