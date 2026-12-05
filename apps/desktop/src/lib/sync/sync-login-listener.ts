import { listen } from "@tauri-apps/api/event";
import { queryClient } from "@/lib/client";
import logger from "@/lib/logger";
import { syncLoginStatusKey } from "./sync-client";
import {
  SYNC_LOGIN_COMPLETED_EVENT,
  SYNC_LOGIN_FAILED_EVENT,
  type SyncLoginCompleted,
  type SyncLoginFailed,
  syncLoginCompletedSchema,
  syncLoginFailedSchema,
} from "./sync-schemas";

export type SyncLoginResult =
  | ({ outcome: "completed" } & SyncLoginCompleted)
  | ({ outcome: "failed" } & SyncLoginFailed);

type SyncLoginSubscriber = (result: SyncLoginResult) => void;

const subscribers = new Set<SyncLoginSubscriber>();
let initialized = false;

const publish = (result: SyncLoginResult) => {
  void queryClient.invalidateQueries({
    queryKey: syncLoginStatusKey(result.server),
  });
  for (const subscriber of subscribers) subscriber(result);
};

const initSyncLoginListener = () => {
  if (initialized) return;
  initialized = true;

  void listen(SYNC_LOGIN_COMPLETED_EVENT, (event) => {
    const parsed = syncLoginCompletedSchema.safeParse(event.payload);
    if (!parsed.success) {
      logger.warn("Ignored a malformed sync sign-in completion event");
      return;
    }
    logger
      .withMetadata({ server: parsed.data.server })
      .info("Signed in to sync server");
    publish({ outcome: "completed", ...parsed.data });
  });

  void listen(SYNC_LOGIN_FAILED_EVENT, (event) => {
    const parsed = syncLoginFailedSchema.safeParse(event.payload);
    if (!parsed.success) {
      logger.warn("Ignored a malformed sync sign-in failure event");
      return;
    }
    logger
      .withMetadata({ server: parsed.data.server, reason: parsed.data.reason })
      .warn("Sync server sign-in failed");
    publish({ outcome: "failed", ...parsed.data });
  });
};

/** Calls `subscriber` with each finished browser sign-in; returns the unsubscribe. */
export const subscribeSyncLoginResults = (
  subscriber: SyncLoginSubscriber,
): (() => void) => {
  subscribers.add(subscriber);
  return () => subscribers.delete(subscriber);
};

initSyncLoginListener();
