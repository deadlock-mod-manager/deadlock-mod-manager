import type { z } from "zod";
import type {
  JsonValue,
  SyncLoginStatus,
  SyncServerCheck,
} from "./sync-schemas";

export type SyncMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/**
 * What Squads needs from a backend, addressed by server origin. The self-hosted sync
 * server is the only implementation; another backend implements the same calls.
 */
export interface SquadsBackend {
  /** Starts a sign-in and opens its page; the result arrives as a login event. */
  signIn: (serverOrigin: string) => Promise<void>;
  signOut: (serverOrigin: string) => Promise<void>;
  loginStatus: (serverOrigin: string) => Promise<SyncLoginStatus>;
  /** Whether the origin is a compatible backend. */
  info: (serverOrigin: string) => Promise<SyncServerCheck>;
  /** Calls a `SYNC_ROUTES` path as the signed-in user and parses the answer with `schema`. */
  request: <T>(
    serverOrigin: string,
    method: SyncMethod,
    route: string,
    schema: z.ZodType<T>,
    body?: JsonValue,
  ) => Promise<T>;
}
