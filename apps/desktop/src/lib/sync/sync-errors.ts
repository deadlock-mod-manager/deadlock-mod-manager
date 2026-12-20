import {
  ForbiddenError,
  NotFoundError,
  ProviderError,
  UnauthorizedError,
} from "@deadlock-mods/common/client-errors";
import { type JsonValue, syncErrorBodySchema } from "./sync-schemas";

/**
 * The error for a non-2xx sync answer. Only the sync server's own `{ error, code }` body
 * says the user is signed out or kept out; any other 401 or 403, as from a proxy, may pass.
 */
export const syncStatusError = (status: number, body: JsonValue) => {
  const serverError = syncErrorBodySchema.safeParse(body);
  const message = serverError.success
    ? serverError.data.error
    : `Sync server answered HTTP ${status}`;
  const fromServer = serverError.success && serverError.data.code !== undefined;
  if (status === 401 && fromServer) return new UnauthorizedError(message);
  if (status === 403 && fromServer) return new ForbiddenError(message);
  if (status === 404) return new NotFoundError(message);
  return new ProviderError(message);
};
