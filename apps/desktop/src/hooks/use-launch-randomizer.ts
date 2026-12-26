import { toast } from "@deadlock-mods/ui/components/sonner";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { readSwapProfile } from "@/lib/mods/read-swap-profile";
import {
  type SwapProfile,
  useUnattendedModSwap,
} from "@/hooks/use-unattended-mod-swap";
import { createLogger } from "@/lib/logger";
import type { ModEntryPoint } from "@/lib/analytics/schema";
import { currentFinding } from "@/lib/launch-health/outdated-mods";
import type { LaunchStep } from "@/lib/launch-progress";
import {
  groupRandomizerPools,
  randomizedGroupModIds,
} from "@/lib/mods/group-randomizer";
import { groupModsByHero } from "@/lib/mods/hero-mods";
import { applyHeroSelection } from "@/lib/mods/hero-selection";
import { dependentsOf, silentFileTree } from "@/lib/mods/silent-file-tree";
import { rollsOnLaunch } from "@/lib/mods/hero-shuffle";
import {
  heroesToRestore,
  heroGroupsOf,
  restoreOwnSkins,
  shuffleRuns,
} from "@/lib/mods/own-skins";
import {
  currentOutcome,
  isRandomizedPool,
  pickRandomOutcome,
  type RandomizerOutcome,
  randomizerPool,
} from "@/lib/mods/skin-randomizer";
import { type State, usePersistedStore } from "@/lib/store";
import { mayTouchProfile } from "@/lib/squads/profile-gate";
import { flushPendingWrites } from "@/lib/store/storage";
import { EMPTY_MOD_GROUPS } from "@/lib/store/slices/mod-groups";
import { syncInstalledVpksFromManifest } from "@/lib/mods/sync-installed-vpks";
import { type LocalMod, type ModFileTree, ModStatus } from "@/types/mods";

const logger = createLogger("launch-randomizer");

const randomizedGroups = (state: State) =>
  (state.getActiveProfile()?.modGroups ?? EMPTY_MOD_GROUPS).filter(
    (group) => group.randomize,
  );

const hasOwnSkinsToRestore = (state: State) =>
  Object.keys(state.ownSkins[state.activeProfileId] ?? {}).length > 0;

/** The checklist step for what the next launch rolls, or null when nothing. */
export const launchRandomizerStep = (state: State): LaunchStep | null => {
  if (randomizedGroups(state).length > 0) {
    return "randomizingMods";
  }
  return shuffleRuns(state) || hasOwnSkinsToRestore(state)
    ? "randomizingSkins"
    : null;
};

/**
 * Rolls one mod for every randomized library group, then a skin for every hero
 * in Shuffle, and puts them on before the game starts. Heroes that left Shuffle
 * get the user's own skins back first if that is still due. It is silent on
 * purpose: the pick is meant to be found in game, so nothing here names a
 * mod, and a failed swap only says that one happened.
 */
export const useLaunchRandomizer = () => {
  const { t } = useTranslation();
  const { uninstallMod, installMod } = useUnattendedModSwap();
  const ownSkinSwap = useUnattendedModSwap({ refuseIfGameRunning: true });

  /**
   * Swaps `active` for one roll from `pool`. Every candidate is checked before
   * anything is taken off, so a mod that turns out to need a file pick is never
   * rolled. A pick that would need a prompt to install (a model conflict with a
   * mod outside the pool, or a missing requirement) is cancelled, and the roll
   * moves on to the rest, what was on before included. Nothing is taken off
   * while another installed mod needs it. Returns false when nothing could be
   * put on, or when the user switched profiles mid-roll.
   */
  const roll = useCallback(
    async (
      pool: RandomizerOutcome<LocalMod>[],
      active: LocalMod[],
      analyticsEntryPoint: ModEntryPoint,
      profile: SwapProfile,
    ) => {
      const onProfile = () =>
        usePersistedStore.getState().activeProfileId === profile.id;
      const dependents = dependentsOf(
        active,
        usePersistedStore.getState().localMods,
      );
      if (dependents.length > 0) {
        logger
          .withMetadata({ dependents: dependents.map((mod) => mod.remoteId) })
          .warn("Skipping a roll that would take off a required mod");
        return false;
      }
      const fileTrees = new Map<string, ModFileTree>();
      const installable: typeof pool = [];
      for (const outcome of pool) {
        if (outcome === null) {
          installable.push(outcome);
          continue;
        }
        const fileTree = await silentFileTree(outcome, profile.manifest).catch(
          () => null,
        );
        if (fileTree) {
          fileTrees.set(outcome.remoteId, fileTree);
          installable.push(outcome);
        } else {
          logger
            .withMetadata({ modId: outcome.remoteId })
            .warn("Skipping a randomized mod that needs a file selection");
        }
      }
      if (installable.length === 0) {
        return false;
      }
      let current = active;
      let candidates = installable;
      while (candidates.length > 0) {
        const pick = pickRandomOutcome(candidates, currentOutcome(current));
        const result = await applyHeroSelection(current, pick ? [pick] : [], {
          uninstall: (mod) =>
            onProfile() ? uninstallMod(mod, profile) : Promise.resolve(false),
          install: (mod) => {
            const fileTree = fileTrees.get(mod.remoteId);
            return fileTree && onProfile()
              ? installMod(
                  mod,
                  fileTree,
                  {
                    analyticsEntryPoint,
                    analyticsOperationKind: "randomize",
                    deferVpkSync: true,
                  },
                  profile,
                )
              : Promise.resolve(false);
          },
        });
        if (result !== "aborted") {
          return true;
        }
        const installed = new Set(
          usePersistedStore
            .getState()
            .localMods.filter((mod) => mod.status === ModStatus.Installed)
            .map((mod) => mod.remoteId),
        );
        current = current.filter((mod) => installed.has(mod.remoteId));
        // A failed uninstall leaves things as they are rather than stacking.
        if (current.length > 0 || !onProfile()) {
          return false;
        }
        candidates = candidates.filter((outcome) => outcome !== pick);
      }
      return false;
    },
    [installMod, uninstallMod],
  );

  /**
   * A roll never picks a `locked` mod, and leaves alone what wears one, since
   * taking it off would read as the user turning it down. It never picks a mod
   * whose files are known to crash the game either.
   */
  const randomize = useCallback(
    async (locked: ReadonlySet<string>) => {
      let failed = false;

      const start = usePersistedStore.getState();
      const profile = await readSwapProfile();
      const mayRoll = (outcome: RandomizerOutcome<LocalMod>) =>
        outcome === null ||
        (!locked.has(outcome.remoteId) &&
          !currentFinding(start.outdatedMods[outcome.remoteId], outcome));
      const wearsLocked = (active: readonly LocalMod[]) =>
        active.some((mod) => locked.has(mod.remoteId));
      const pools = groupRandomizerPools(
        randomizedGroups(start),
        usePersistedStore.getState().localMods,
        profile.manifest,
      );
      for (const { group, pool, active } of pools) {
        const rollable = pool.filter(mayRoll);
        if (wearsLocked(active) || !isRandomizedPool(rollable)) continue;
        try {
          failed =
            !(await roll(rollable, active, "library", profile)) || failed;
        } catch (error) {
          logger
            .withMetadata({ groupId: group.id })
            .withError(error)
            .error("Randomizing a mod group failed");
          failed = true;
        }
      }

      // A hero with a skin in a randomized group already got its roll there, and
      // a second change would take that skin straight back off. Hidden skins
      // count too: the hero list leaves them out but they still get installed.
      const state = usePersistedStore.getState();
      const rolled = randomizedGroupModIds(pools.map(({ group }) => group));
      const rolledHeroes = groupModsByHero(
        state.localMods.filter((mod) => rolled.has(mod.remoteId)),
        { includeExtras: false, hidden: new Set() },
      );
      // The user can switch profiles while the groups roll.
      const rolls =
        shuffleRuns(state) && mayTouchProfile(state, profile.id, false)
          ? [...heroGroupsOf(state)].flatMap(([hero, group]) => {
              const pool = randomizerPool(hero, group, state).filter(mayRoll);
              return rollsOnLaunch(hero, group, state) &&
                isRandomizedPool(pool) &&
                !rolledHeroes.has(hero) &&
                !wearsLocked(group.activeSkins)
                ? [{ hero, pool, active: group.activeSkins }]
                : [];
            })
          : [];
      state.saveOwnSkins(
        profile.id,
        Object.fromEntries(
          rolls.map(({ hero, active }) => [
            hero,
            active.map((mod) => mod.remoteId),
          ]),
        ),
      );
      if (rolls.length > 0 && !(await flushPendingWrites())) {
        logger.error("Could not save the user's own skins, so none was rolled");
        failed = true;
        rolls.length = 0;
      }
      for (const { hero, pool, active } of rolls) {
        try {
          failed = !(await roll(pool, active, "skins", profile)) || failed;
        } catch (error) {
          logger
            .withMetadata({ hero })
            .withError(error)
            .error("Randomizing a hero failed");
          failed = true;
        }
      }

      for (const hero of heroesToRestore(usePersistedStore.getState())) {
        if (rolledHeroes.has(hero)) continue;
        const result = await restoreOwnSkins(ownSkinSwap, profile, hero);
        if (result === "stopped") break;
        failed = result === "failed" || failed;
      }

      // Swaps skip their own manifest read; this one covers the whole roll,
      // failed swaps included, for the profile the roll installed into.
      await syncInstalledVpksFromManifest(profile.folder, profile.id);

      if (failed) {
        toast.warning(t("launch.randomizerFailed"));
      }
    },
    [roll, ownSkinSwap, t],
  );

  return { randomize };
};
