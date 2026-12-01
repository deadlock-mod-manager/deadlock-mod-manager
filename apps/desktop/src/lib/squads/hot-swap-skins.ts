import type { LoadoutMod } from "@deadlock-mods/shared";
import { type LocalMod, ModStatus } from "@/types/mods";
import type { InstallAction, ReconciliationPlan } from "./reconcile.types";

export type HotSwapSkin = {
  heroKey: string;
  memberId: string;
  /** The friend's copy, whose file pick chooses the VPKs. */
  mod: LoadoutMod;
};

export type HotSwapSkins = {
  /** On this PC, one per hero: these can show from the next match. */
  ready: HotSwapSkin[];
  /** Not downloaded yet; they can show from a later match once on disk. */
  notDownloaded: HotSwapSkin[];
};

const ON_DISK: ReadonlySet<ModStatus> = new Set([
  ModStatus.Downloaded,
  ModStatus.Installed,
  ModStatus.FailedToInstall,
]);

/**
 * The friend skins this session would put on if the game were closed: its
 * deferred installs and the proposals the user accepted, which wait without a
 * defer. Skins installed before launch are already loaded and are left out.
 *
 * shortcut: deferred restores are ignored, so a friend's skin removed
 * mid-session stays until the game closes.
 */
export const hotSwapSkins = (
  plan: ReconciliationPlan,
  isAccepted: (proposeKey: string) => boolean,
  localMods: readonly Pick<
    LocalMod,
    "remoteId" | "status" | "usesCriticalPaths"
  >[],
): HotSwapSkins => {
  const byHero = new Map<string, InstallAction>();
  for (const action of plan) {
    const install =
      action.kind === "defer" && action.action.kind === "install"
        ? action.action
        : action.kind === "propose" && isAccepted(action.key)
          ? action.install
          : null;
    if (install && !byHero.has(install.record.heroKey)) {
      byHero.set(install.record.heroKey, install);
    }
  }
  const skins: HotSwapSkins = { ready: [], notDownloaded: [] };
  for (const [heroKey, { mod, record }] of byHero) {
    const local = localMods.find((entry) => entry.remoteId === mod.remoteId);
    // Such a mod never goes on unattended, so it is not shown either.
    if (local?.usesCriticalPaths) continue;
    const skin = { heroKey, memberId: record.memberId, mod };
    if (local && ON_DISK.has(local.status)) skins.ready.push(skin);
    else skins.notDownloaded.push(skin);
  }
  return skins;
};

/** A hero whose look changes from the next match. */
export type NextMatchHero = {
  heroKey: string;
  /** The friend's mod to show. */
  show: string;
  /** Skins mounted at launch that the game's own files hide. */
  hide: string[];
  friend: HotSwapSkin;
};

/**
 * The heroes the next match changes. Each friend's skin hides the skins
 * mounted at launch for its hero. One that is already mounted shows by itself
 * only when no other launch skin of its hero is hidden: otherwise it goes in
 * too, so the base game's files that hide its sibling never cover the paths
 * both ship.
 */
export const nextMatchHeroes = (
  friends: readonly HotSwapSkin[],
  mounted: ReadonlyMap<string, readonly string[]>,
): NextMatchHero[] =>
  friends.flatMap((friend) => {
    const show = friend.mod.remoteId;
    const launch = mounted.get(friend.heroKey) ?? [];
    const hide = launch.filter((remoteId) => remoteId !== show);
    return launch.includes(show) && hide.length === 0
      ? []
      : [{ heroKey: friend.heroKey, show, hide, friend }];
  });

export type HotSwapStep = "apply" | "remove" | "none";

/**
 * What a cycle does with the next match's skins while the game runs.
 * `heroes` counts the heroes to change, or is null when the cycle could not
 * tell, which leaves them as they are.
 */
export const hotSwapStep = (
  gameRunning: boolean,
  enabled: boolean,
  heroes: number | null,
): HotSwapStep => {
  if (!gameRunning) return "none";
  if (!enabled) return "remove";
  if (heroes === null) return "none";
  return heroes === 0 ? "remove" : "apply";
};
