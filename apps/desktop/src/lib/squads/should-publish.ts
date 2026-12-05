import type { Loadout } from "@deadlock-mods/shared";
import { loadoutsEqual } from "./build-loadout";

export const EMPTY_LOADOUT: Loadout = { version: "1", heroes: [] };

export type ShouldPublishInput = {
  syncServerUrl: string | null;
  shareSkins: boolean;
  /** Signed in to `syncServerUrl`, whether or not sharing is on. */
  signedIn: boolean;
  builtLoadout: Loadout;
  lastPublished: ReadonlyMap<string, Loadout>;
  gameLaunchRandomizerPending: boolean;
};

export type PublishPlan = {
  publish: { origin: string; loadout: Loadout } | null;
  /** Origins that still hold a loadout this user no longer shares there. */
  clear: string[];
};

const NOTHING: PublishPlan = { publish: null, clear: [] };

export const shouldPublish = ({
  syncServerUrl,
  shareSkins,
  signedIn,
  builtLoadout,
  lastPublished,
  gameLaunchRandomizerPending,
}: ShouldPublishInput): PublishPlan => {
  if (gameLaunchRandomizerPending) return NOTHING;

  const target = shareSkins ? syncServerUrl : null;
  const clear = [...lastPublished]
    .filter(
      ([origin, loadout]) => origin !== target && loadout.heroes.length > 0,
    )
    .map(([origin]) => origin);
  // Nothing is known about this origin yet, so a clear lost to a restart is retried.
  if (
    !shareSkins &&
    syncServerUrl !== null &&
    signedIn &&
    !lastPublished.has(syncServerUrl)
  ) {
    clear.push(syncServerUrl);
  }

  const last = target === null ? undefined : lastPublished.get(target);
  const publish =
    target !== null && signedIn && !(last && loadoutsEqual(last, builtLoadout))
      ? { origin: target, loadout: builtLoadout }
      : null;

  return { publish, clear };
};
