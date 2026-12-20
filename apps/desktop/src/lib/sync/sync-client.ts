import { ValidationError } from "@deadlock-mods/common/client-errors";
import { startLoginResponseSchema } from "@deadlock-mods/shared";
import { type InvokeArgs, invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { z } from "zod";
import { queryClient } from "@/lib/client";
import type { SyncServerInfo } from "@/types/generated/SyncServerInfo";
import {
  type JsonValue,
  type SyncLoginStatus,
  syncJoinLinkSchema,
  syncLoginStatusSchema,
  syncResponseSchema,
  syncServerCheckSchema,
} from "./sync-schemas";
import type { SquadsBackend, SyncMethod } from "./squads-backend";
import { syncStatusError } from "./sync-errors";

export const syncLoginStatusKey = (serverOrigin: string) => [
  "sync",
  "login-status",
  serverOrigin,
];

export const syncServerInfoKey = (serverOrigin: string) => [
  "sync",
  "server-info",
  serverOrigin,
];

const invokeParsed = async <T>(
  schema: z.ZodType<T>,
  command: string,
  args: InvokeArgs,
): Promise<T> => {
  const parsed = schema.safeParse(await invoke(command, args));
  if (!parsed.success) {
    throw new ValidationError(`Invalid ${command} result`, parsed.error);
  }
  return parsed.data;
};

const startSyncLogin = async (serverOrigin: string): Promise<void> => {
  const { url } = await invokeParsed(
    startLoginResponseSchema,
    "sync_login_start",
    { serverOrigin },
  );
  await openUrl(url);
};

const getSyncLoginStatus = (serverOrigin: string): Promise<SyncLoginStatus> =>
  invokeParsed(syncLoginStatusSchema, "sync_login_status", { serverOrigin });

/** Asks the server's public `/info` whether it is a compatible sync server. */
const checkSyncServer = (serverOrigin: string): Promise<SyncServerInfo> =>
  invokeParsed(syncServerCheckSchema, "sync_server_info", { serverOrigin });

/** The invite link a deep link left waiting, handed out once. */
export const takePendingSyncJoin = () =>
  invokeParsed(syncJoinLinkSchema.nullable(), "sync_take_pending_join", {});

const syncLogout = (serverOrigin: string): Promise<void> =>
  invoke<void>("sync_logout", { serverOrigin });

/**
 * Calls a `/v1/` route on the sync server with that server's token, attached
 * in Rust. Rejects non-2xx answers and bodies that do not match `schema`.
 * The server's own 401 also signs the app out of it.
 */
const syncRequest = async <T>(
  serverOrigin: string,
  method: SyncMethod,
  route: string,
  schema: z.ZodType<T>,
  body?: JsonValue,
): Promise<T> => {
  const response = await invokeParsed(syncResponseSchema, "sync_request", {
    serverOrigin,
    method,
    route,
    body: body ?? null,
  });
  if (response.status === 401) {
    void queryClient.invalidateQueries({
      queryKey: syncLoginStatusKey(serverOrigin),
    });
  }
  if (response.status < 200 || response.status >= 300) {
    throw syncStatusError(response.status, response.body);
  }
  const parsed = schema.safeParse(response.body);
  if (!parsed.success) {
    throw new ValidationError(
      `Invalid sync server response to ${method}`,
      parsed.error,
    );
  }
  return parsed.data;
};

export const selfHostedSquadsBackend: SquadsBackend = {
  signIn: startSyncLogin,
  signOut: syncLogout,
  loginStatus: getSyncLoginStatus,
  info: checkSyncServer,
  request: syncRequest,
};
