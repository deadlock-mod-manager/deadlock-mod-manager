import { type DependencyList, useEffect, useRef } from "react";
import { createLogger } from "@/lib/logger";
import { type State, usePersistedStore } from "@/lib/store";
import { subscribeSyncLoginResults } from "@/lib/sync/use-sync-auth";

const logger = createLogger("squads");

/** One kind of state kept in step with the sync server. */
type ServerSync = {
  /** One pass; never two at once. */
  sync: () => Promise<void>;
  debounceMs: number;
  /** Logged when a pass throws; the next change tries again. */
  failure: string;
  /** Store changes that call for a pass. */
  changed?: (state: State, previous: State) => boolean;
  /** Other sources that call for a pass; returns its unsubscribe. */
  subscribe?: (schedule: () => void) => () => void;
  /** Before the pass a sign-in schedules: it may be another account, so what was sent there no longer counts. */
  signedIn?: (server: string) => void;
};

/**
 * Runs a sync pass once mounted and after each change, debounced and one at a
 * time. `setUp` runs again when `deps` change; null sets nothing up.
 */
export const useServerSync = (
  setUp: () => ServerSync | null,
  deps: DependencyList = [],
): void => {
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    const config = setUp();
    if (!config) return;
    const { sync, debounceMs, failure, changed, subscribe, signedIn } = config;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        queue.current = queue.current.then(sync).catch((error) => {
          logger.withError(error).error(failure);
        });
      }, debounceMs);
    };
    const stops = [
      changed &&
        usePersistedStore.subscribe((state, previous) => {
          if (changed(state, previous)) schedule();
        }),
      subscribe?.(schedule),
      signedIn &&
        subscribeSyncLoginResults((result) => {
          signedIn(result.server);
          schedule();
        }),
    ];
    schedule();
    return () => {
      clearTimeout(timer);
      for (const stop of stops) stop?.();
    };
  }, deps);
};
