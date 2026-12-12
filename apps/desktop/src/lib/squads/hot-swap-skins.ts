import type { LoadoutMod } from "@deadlock-mods/shared";
import type { OwnSkinPick } from "@/lib/store/slices/next-match-skins";
import { isOnDisk } from "@/lib/download/status";
import type { LocalMod } from "@/types/mods";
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

/**
 * The friend skins this session would put on if the game were closed: its
 * deferred installs, accepted offers included. Skins installed before launch
 * are already loaded and are left out.
 *
 * shortcut: deferred restores are ignored, so a friend's skin removed
 * mid-session stays until the game closes. Showing the user's skin again is a
 * next-match hero that hides the friend's skin and shows the displaced one.
 */
export const hotSwapSkins = (
  plan: ReconciliationPlan,
  localMods: readonly Pick<
    LocalMod,
    "remoteId" | "status" | "usesCriticalPaths"
  >[],
): HotSwapSkins => {
  const byHero = new Map<string, InstallAction>();
  for (const action of plan) {
    if (action.kind !== "defer" || action.action.kind !== "install") continue;
    const install = action.action;
    if (!byHero.has(install.record.heroKey)) {
      byHero.set(install.record.heroKey, install);
    }
  }
  const skins: HotSwapSkins = { ready: [], notDownloaded: [] };
  for (const [heroKey, { mod, record }] of byHero) {
    const local = localMods.find((entry) => entry.remoteId === mod.remoteId);
    // Such a mod never goes on unattended, so it is not shown either.
    if (local?.usesCriticalPaths) continue;
    const skin = { heroKey, memberId: record.memberId, mod };
    if (local && isOnDisk(local.status)) skins.ready.push(skin);
    else skins.notDownloaded.push(skin);
  }
  return skins;
};

/** A hero whose look changes from the next match. */
export type NextMatchHero = {
  heroKey: string;
  /** The mod to show; null shows what remains once `hide` is hidden. */
  show: string | null;
  /** Skins mounted at launch that the game's own files hide. */
  hide: string[];
  /** Set when a friend's skin is shown. */
  friend: HotSwapSkin | null;
};

/**
 * The heroes the next match changes. An own pick replaces a friend's skin for
 * its hero; a null pick is the game's own look. Each wanted skin hides the
 * skins mounted at launch for its hero. A wanted skin that is already mounted
 * shows by itself only when no other launch skin of its hero is hidden:
 * otherwise it goes in too, so the base game's files that hide its sibling
 * never cover the paths both ship.
 */
export const nextMatchHeroes = (
  friends: readonly HotSwapSkin[],
  own: readonly Pick<OwnSkinPick, "heroKey" | "remoteId">[],
  mounted: ReadonlyMap<string, readonly string[]>,
): NextMatchHero[] => {
  const wanted = new Map<
    string,
    { show: string | null; friend: HotSwapSkin | null }
  >();
  for (const friend of friends) {
    wanted.set(friend.heroKey, { show: friend.mod.remoteId, friend });
  }
  for (const pick of own) {
    wanted.set(pick.heroKey, { show: pick.remoteId, friend: null });
  }
  return [...wanted].flatMap(([heroKey, { show, friend }]) => {
    const launch = mounted.get(heroKey) ?? [];
    const hide = launch.filter((remoteId) => remoteId !== show);
    const shown =
      show !== null && launch.includes(show) && hide.length === 0 ? null : show;
    return shown === null && hide.length === 0
      ? []
      : [{ heroKey, show: shown, hide, friend }];
  });
};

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
