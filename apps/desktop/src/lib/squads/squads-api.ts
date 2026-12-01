import {
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "@deadlock-mods/common/client-errors";
import {
  type CreateInviteInput,
  type CreateSquadInput,
  type CreateSquadResponse,
  createSquadResponseSchema,
  type JoinSquadInput,
  type Squad,
  type SquadInvite,
  squadInviteSchema,
  type UpdateProfileInput,
  squadSchema,
  squadsResponseSchema,
  SYNC_ROUTES,
} from "@deadlock-mods/shared";
import { z } from "zod";
import type { SquadsBackend } from "@/lib/sync/squads-backend";
import { selfHostedSquadsBackend } from "@/lib/sync/sync-client";

const SQUADS_ROUTE = SYNC_ROUTES.squads;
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

  const updateProfile = (
    serverOrigin: string,
    input: UpdateProfileInput,
  ): Promise<null> =>
    request(serverOrigin, "PUT", SYNC_ROUTES.me, noContent, input);

  return {
    listSquads,
    createSquad,
    joinSquad,
    createSquadInvite,
    leaveSquad,
    deleteSquad,
    kickSquadMember,
    updateProfile,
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
  updateProfile,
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
