import {
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "@deadlock-mods/common/client-errors";
import {
  type AddSquadPickInput,
  type CreateFriendInvitationsInput,
  type CreateInviteInput,
  type CreateSquadInput,
  type CreateSquadResponse,
  createSquadResponseSchema,
  type IncomingFriendInvitation,
  incomingFriendInvitationsResponseSchema,
  type JoinSquadInput,
  type Loadout,
  lookupUsersResponseSchema,
  MAX_USER_LOOKUP_BATCH,
  MAX_USER_LOOKUP_IDS,
  type OwnLoadout,
  type OwnProfile,
  ownLoadoutSchema,
  ownProfileSchema,
  type SetPickUsesInput,
  type Squad,
  type SquadInvite,
  squadInviteSchema,
  type UpdateProfileInput,
  type UpdateSquadPickInput,
  type UpdateStatusInput,
  squadSchema,
  squadsResponseSchema,
  SYNC_ROUTES,
} from "@deadlock-mods/shared";
import { z } from "zod";
import { createLogger } from "@/lib/logger";
import type { SquadsBackend } from "@/lib/sync/squads-backend";
import { selfHostedSquadsBackend } from "@/lib/sync/sync-client";

const logger = createLogger("squads");
const SQUADS_ROUTE = SYNC_ROUTES.squads;
const INVITATIONS_ROUTE = SYNC_ROUTES.invitations;
const noContent = z.null();

const squadRoute = (squadId: string) =>
  `${SQUADS_ROUTE}/${encodeURIComponent(squadId)}`;

/** The Squads calls over `backend`, so another backend can stand in for the self-hosted server. */
export const createSquadsApi = ({
  request,
}: Pick<SquadsBackend, "request">) => {
  const listSquads = (serverOrigin: string): Promise<Squad[]> =>
    request(serverOrigin, "GET", SQUADS_ROUTE, squadsResponseSchema);

  const createSquad = (
    serverOrigin: string,
    input: CreateSquadInput,
  ): Promise<CreateSquadResponse> =>
    request(
      serverOrigin,
      "POST",
      SQUADS_ROUTE,
      createSquadResponseSchema,
      input,
    );

  const joinSquad = (
    serverOrigin: string,
    input: JoinSquadInput,
  ): Promise<Squad> =>
    request(serverOrigin, "POST", SYNC_ROUTES.joinSquad, squadSchema, input);

  const createSquadInvite = (
    serverOrigin: string,
    squadId: string,
    input: CreateInviteInput,
  ): Promise<SquadInvite> =>
    request(
      serverOrigin,
      "POST",
      `${squadRoute(squadId)}/invites`,
      squadInviteSchema,
      input,
    );

  const leaveSquad = (serverOrigin: string, squadId: string): Promise<null> =>
    request(serverOrigin, "POST", `${squadRoute(squadId)}/leave`, noContent);

  const deleteSquad = (serverOrigin: string, squadId: string): Promise<null> =>
    request(serverOrigin, "DELETE", squadRoute(squadId), noContent);

  const kickSquadMember = (
    serverOrigin: string,
    squadId: string,
    steamId: string,
  ): Promise<null> =>
    request(
      serverOrigin,
      "DELETE",
      `${squadRoute(squadId)}/members/${encodeURIComponent(steamId)}`,
      noContent,
    );

  const setSquadSharesSkins = (
    serverOrigin: string,
    squadId: string,
    sharesSkins: boolean,
  ): Promise<null> =>
    request(serverOrigin, "PATCH", `${squadRoute(squadId)}/me`, noContent, {
      sharesSkins,
    });

  const addSquadPick = (
    serverOrigin: string,
    squadId: string,
    input: AddSquadPickInput,
  ): Promise<Squad> =>
    request(
      serverOrigin,
      "POST",
      `${squadRoute(squadId)}/picks`,
      squadSchema,
      input,
    );

  const removeSquadPick = (
    serverOrigin: string,
    squadId: string,
    remoteId: string,
  ): Promise<null> =>
    request(
      serverOrigin,
      "DELETE",
      `${squadRoute(squadId)}/picks/${encodeURIComponent(remoteId)}`,
      noContent,
    );

  const updateSquadPickNote = (
    serverOrigin: string,
    squadId: string,
    remoteId: string,
    input: UpdateSquadPickInput,
  ): Promise<null> =>
    request(
      serverOrigin,
      "PATCH",
      `${squadRoute(squadId)}/picks/${encodeURIComponent(remoteId)}`,
      noContent,
      input,
    );

  const setPickUses = (
    serverOrigin: string,
    squadId: string,
    input: SetPickUsesInput,
  ): Promise<null> =>
    request(
      serverOrigin,
      "PUT",
      `${squadRoute(squadId)}/picks/uses`,
      noContent,
      input,
    );

  const inviteSteamFriends = (
    serverOrigin: string,
    squadId: string,
    input: CreateFriendInvitationsInput,
  ): Promise<null> =>
    request(
      serverOrigin,
      "POST",
      `${squadRoute(squadId)}/invitations`,
      noContent,
      input,
    );

  const revokeFriendInvitation = (
    serverOrigin: string,
    squadId: string,
    steamId: string,
  ): Promise<null> =>
    request(
      serverOrigin,
      "DELETE",
      `${squadRoute(squadId)}/invitations/${encodeURIComponent(steamId)}`,
      noContent,
    );

  const invitationRoute = (squadId: string) =>
    `${INVITATIONS_ROUTE}/${encodeURIComponent(squadId)}`;

  const listIncomingInvitations = (
    serverOrigin: string,
  ): Promise<IncomingFriendInvitation[]> =>
    request(
      serverOrigin,
      "GET",
      INVITATIONS_ROUTE,
      incomingFriendInvitationsResponseSchema,
    );

  const acceptFriendInvitation = (
    serverOrigin: string,
    squadId: string,
  ): Promise<Squad> =>
    request(
      serverOrigin,
      "POST",
      `${invitationRoute(squadId)}/accept`,
      squadSchema,
    );

  const declineFriendInvitation = (
    serverOrigin: string,
    squadId: string,
  ): Promise<null> =>
    request(serverOrigin, "DELETE", invitationRoute(squadId), noContent);

  const updateProfile = (
    serverOrigin: string,
    input: UpdateProfileInput,
  ): Promise<null> =>
    request(serverOrigin, "PUT", SYNC_ROUTES.me, noContent, input);

  const getOwnProfile = (serverOrigin: string): Promise<OwnProfile> =>
    request(serverOrigin, "GET", SYNC_ROUTES.me, ownProfileSchema);

  /**
   * Sends the first ids the server's hourly budget covers, in batches one after another, and keeps what
   * the batches before a failure found. A server without lookups answers 404 and finds no one; any other
   * failure of the first batch throws, so a cached result survives it.
   */
  const lookupSquadUsers = async (
    serverOrigin: string,
    steamIds: readonly string[],
  ): Promise<string[]> => {
    const found: string[] = [];
    const ids = steamIds.slice(0, MAX_USER_LOOKUP_IDS);
    for (let start = 0; start < ids.length; start += MAX_USER_LOOKUP_BATCH) {
      try {
        const { squadUsers } = await request(
          serverOrigin,
          "POST",
          SYNC_ROUTES.userLookup,
          lookupUsersResponseSchema,
          { steamIds: ids.slice(start, start + MAX_USER_LOOKUP_BATCH) },
        );
        found.push(...squadUsers);
      } catch (error) {
        if (error instanceof NotFoundError) break;
        if (start === 0) throw error;
        logger.withError(error).warn("Squad user lookup stopped");
        break;
      }
    }
    return found;
  };

  const updateGameStatus = (
    serverOrigin: string,
    input: UpdateStatusInput,
  ): Promise<null> =>
    request(serverOrigin, "PUT", SYNC_ROUTES.myStatus, noContent, input);

  const putLoadout = (
    serverOrigin: string,
    loadout: Loadout,
  ): Promise<OwnLoadout> =>
    request(serverOrigin, "PUT", SYNC_ROUTES.loadout, ownLoadoutSchema, {
      loadout,
    });

  return {
    listSquads,
    createSquad,
    joinSquad,
    createSquadInvite,
    leaveSquad,
    deleteSquad,
    kickSquadMember,
    setSquadSharesSkins,
    addSquadPick,
    removeSquadPick,
    updateSquadPickNote,
    setPickUses,
    inviteSteamFriends,
    revokeFriendInvitation,
    listIncomingInvitations,
    acceptFriendInvitation,
    declineFriendInvitation,
    updateProfile,
    getOwnProfile,
    lookupSquadUsers,
    updateGameStatus,
    putLoadout,
  };
};

export const {
  listSquads,
  createSquad,
  joinSquad,
  createSquadInvite,
  leaveSquad,
  deleteSquad,
  kickSquadMember,
  setSquadSharesSkins,
  addSquadPick,
  removeSquadPick,
  updateSquadPickNote,
  setPickUses,
  inviteSteamFriends,
  revokeFriendInvitation,
  listIncomingInvitations,
  acceptFriendInvitation,
  declineFriendInvitation,
  updateProfile,
  getOwnProfile,
  lookupSquadUsers,
  updateGameStatus,
  putLoadout,
} = createSquadsApi(selfHostedSquadsBackend);

export type SquadErrorKind =
  | "unauthorized"
  | "forbidden"
  | "notFound"
  | "unavailable";

/** Anything but a recognised HTTP answer is shown as the server being unavailable. */
export const classifySquadError = (error: Error): SquadErrorKind => {
  if (error instanceof UnauthorizedError) return "unauthorized";
  if (error instanceof ForbiddenError) return "forbidden";
  if (error instanceof NotFoundError) return "notFound";
  return "unavailable";
};
