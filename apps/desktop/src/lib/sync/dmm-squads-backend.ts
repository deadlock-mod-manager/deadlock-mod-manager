import {
  ForbiddenError,
  NotFoundError,
  ProviderError,
  UnauthorizedError,
  ValidationError,
} from "@deadlock-mods/common/client-errors";
import {
  DMM_SQUADS_SYNC_PREFIX,
  FRIEND_V3_ROUTES,
  friendsMeV3ResponseSchema,
  SYNC_PROTOCOL_VERSION,
} from "@deadlock-mods/shared";
import { z } from "zod";
import { PRODUCTION_SERVER_URL, SERVER_URL } from "@/lib/config";
import { ensureValidToken, hasTokens } from "@/lib/auth/token";
import { initiateOIDCLogin } from "@/lib/auth/oidc";
import { createLogger } from "@/lib/logger";
import { runtimeServiceOrigin } from "@/lib/runtime-bootstrap";
import { fetchService } from "@/lib/service-health";
import type { SquadsBackend, SyncMethod } from "./squads-backend";
import type { JsonValue, SyncLoginStatus } from "./sync-schemas";

const logger = createLogger("dmm-squads");

/** The DMM API stands in for a sync server at its own origin, so every origin-keyed Squads state works unchanged. */
export const dmmSquadsOrigin = (): string =>
  new URL(runtimeServiceOrigin("dmmApi", SERVER_URL)).origin;

export const isDmmSquadsOrigin = (origin: string | null): boolean =>
  origin === dmmSquadsOrigin();

// Dev builds share the production state file, so the file always names DMM by its
// production origin and memory uses the DMM API this build talks to.
export const loadedSyncServerUrl = (saved: string | null): string | null =>
  saved === PRODUCTION_SERVER_URL ? dmmSquadsOrigin() : saved;

export const savedSyncServerUrl = (url: string | null): string | null =>
  isDmmSquadsOrigin(url) ? PRODUCTION_SERVER_URL : url;

const refusalReasonSchema = z.enum([
  "steamNotLinked",
  "limitReached",
  "accountRequired",
  "self",
]);
export type DmmRefusalReason = z.infer<typeof refusalReasonSchema>;

const refusalBodySchema = z.object({
  data: z.object({ reason: refusalReasonSchema }),
});

/** A refusal the DMM API explained in its error body's `data.reason`, such as a reached friend limit. */
export class DmmRefusalError extends ForbiddenError {
  constructor(
    message: string,
    readonly reason: DmmRefusalReason,
  ) {
    super(message);
  }
}

export class DmmRateLimitError extends ProviderError {}

const refusalReason = (text: string): DmmRefusalReason | null => {
  try {
    return (
      refusalBodySchema.safeParse(JSON.parse(text)).data?.data.reason ?? null
    );
  } catch {
    return null;
  }
};

const statusError = (status: number, path: string, body: string) => {
  const message = `DMM API answered HTTP ${status} for ${path}`;
  const reason = status === 400 || status === 403 ? refusalReason(body) : null;
  if (reason !== null) return new DmmRefusalError(message, reason);
  if (status === 401) return new UnauthorizedError(message);
  if (status === 403) return new ForbiddenError(message);
  if (status === 404) return new NotFoundError(message);
  if (status === 429) return new DmmRateLimitError(message);
  return new ProviderError(message);
};

/** Calls the DMM API as the signed-in DMM user; an empty answer parses as `null`. */
export const dmmRequest = async <T>(
  method: SyncMethod,
  path: string,
  schema: z.ZodType<T>,
  body?: JsonValue,
): Promise<T> => {
  const token = await ensureValidToken();
  if (!token) throw new UnauthorizedError("Not signed in to DMM");
  let response: Response;
  try {
    response = await fetchService("api", `${dmmSquadsOrigin()}/api${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined && { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (cause) {
    logger
      .withMetadata({ method, path })
      .withError(cause)
      .warn("DMM API unreachable");
    throw new ProviderError(`DMM API unreachable for ${path}`, cause);
  }
  const text = await response.text();
  if (!response.ok) throw statusError(response.status, path, text);
  let json: JsonValue;
  try {
    json = text === "" ? null : JSON.parse(text);
  } catch (cause) {
    throw new ValidationError(
      `DMM API answered ${path} with invalid JSON`,
      cause,
    );
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new ValidationError(
      `Invalid DMM API response to ${method} ${path}`,
      parsed.error,
    );
  }
  return parsed.data;
};

/** Signed in once the DMM account has a linked Steam account, which is what Squads identify people by. */
const loginStatus = async (): Promise<SyncLoginStatus> => {
  if (!hasTokens()) return { signedIn: false, steamId: null };
  try {
    const { steamId } = await dmmRequest(
      "GET",
      FRIEND_V3_ROUTES.me,
      friendsMeV3ResponseSchema,
    );
    return { signedIn: steamId !== null, steamId };
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return { signedIn: false, steamId: null };
    }
    throw error;
  }
};

/**
 * Squads over the DMM API: the user's DMM sign-in, and the self-hosted sync routes answered
 * for their friends. Leaving keeps the DMM sign-in, which other features use.
 */
export const dmmSquadsBackend: SquadsBackend = {
  signIn: () => initiateOIDCLogin(),
  signOut: async () => undefined,
  loginStatus: () => loginStatus(),
  info: async () => ({ status: "ok", protocol: SYNC_PROTOCOL_VERSION }),
  request: (_origin, method, route, schema, body) =>
    dmmRequest(method, `${DMM_SQUADS_SYNC_PREFIX}${route}`, schema, body),
};
