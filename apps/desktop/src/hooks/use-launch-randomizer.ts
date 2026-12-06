import { toast } from "@deadlock-mods/ui/components/sonner";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  dependentsOf,
  type SwapProfile,
  silentFileTree,
  useUnattendedModSwap,
} from "@/hooks/use-unattended-mod-swap";
import { createLogger } from "@/lib/logger";
import type { ModEntryPoint } from "@/lib/analytics/schema";
import type { LaunchStep } from "@/lib/launch-progress";
import {
  groupRandomizerPools,
  randomizedGroupModIds,
} from "@/lib/mods/group-randomizer";
import { groupModsByHero } from "@/lib/mods/hero-mods";
import { applyHeroSelection } from "@/lib/mods/hero-selection";
import {
  currentOutcome,
  isRandomizedPool,
  pickRandomOutcome,
  type RandomizerOutcome,
  randomizerPool,
} from "@/lib/mods/skin-randomizer";
import { isFeatureEnabled } from "@/lib/features";
import { friendPlacedModIds } from "@/lib/squads/provenance";
import { type State, usePersistedStore } from "@/lib/store";
import { EMPTY_MOD_GROUPS } from "@/lib/store/slices/mod-groups";
import { syncInstalledVpksFromManifest } from "@/lib/mods/sync-installed-vpks";
import { getProfileVpkSnapshot } from "@/lib/tauri-commands";
import { type LocalMod, type ModFileTree, ModStatus } from "@/types/mods";

const logger = createLogger("launch-randomizer");

const randomizedGroups = (state: State) =>
  (state.getActiveProfile()?.modGroups ?? EMPTY_MOD_GROUPS).filter(
    (group) => group.randomize,
  );

// Turning Hero Skins off hides the randomizer switch, so it stops rolling too.
const skinRandomizerActive = (state: State) =>
  state.skinRandomizerEnabled && isFeatureEnabled(state, "skins");

/**
 * Skins a squad friend put on: a roll never picks them, and leaves alone what
 * wears one, since taking it off would read as the user turning it down.
 */
const friendSkinsOn = (state: State) =>
  friendPlacedModIds(
    state.friendSkinRecords.filter(
      (record) => record.profileId === state.activeProfileId,
    ),
  );

/** The checklist step for what the next launch rolls, or null when nothing. */
export const launchRandomizerStep = (state: State): LaunchStep | null => {
  if (randomizedGroups(state).length > 0) {
    return "randomizingMods";
  }
  return skinRandomizerActive(state) ? "randomizingSkins" : null;
};

/**
 * Rolls one mod for every randomized library group, then a skin for every hero
 * with a randomizer pool, and puts them on before the game starts. It is silent
 * on purpose: the pick is meant to be found in game, so nothing here names a
 * mod, and a failed swap only says that one happened.
 */
export const useLaunchRandomizer = () => {
  const { t } = useTranslation();
  const { uninstallMod, installMod } = useUnattendedModSwap();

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

  const randomize = useCallback(async () => {
    let failed = false;

    const start = usePersistedStore.getState();
    const folder = start.getActiveProfile()?.folderName ?? null;
    const profile: SwapProfile = {
      id: start.activeProfileId,
      folder,
      // It only lets more variant mods roll, so a failed read leaves them out.
      manifest: await getProfileVpkSnapshot(folder)
        .then((snapshot) => snapshot.manifest)
        .catch((error) => {
          logger
            .withMetadata({ profileFolder: folder })
            .withError(error)
            .warn("Rolling without the profile manifest");
          return undefined;
        }),
    };
    const friendSkins = friendSkinsOn(start);
    const notFriendSkin = (outcome: RandomizerOutcome<LocalMod>) =>
      outcome === null || !friendSkins.has(outcome.remoteId);
    const wearsFriendSkin = (active: readonly LocalMod[]) =>
      active.some((mod) => friendSkins.has(mod.remoteId));
    const pools = groupRandomizerPools(
      randomizedGroups(start),
      usePersistedStore.getState().localMods,
      profile.manifest,
    );
    for (const { group, pool, active } of pools) {
      const rollable = pool.filter(notFriendSkin);
      if (wearsFriendSkin(active) || !isRandomizedPool(rollable)) continue;
      try {
        failed = !(await roll(rollable, active, "library", profile)) || failed;
      } catch (error) {
        logger
          .withMetadata({ groupId: group.id })
          .withError(error)
          .error("Randomizing a mod group failed");
        failed = true;
      }
    }

    const state = usePersistedStore.getState();
    if (skinRandomizerActive(state)) {
      // A hero with a skin in a randomized group already got its roll there,
      // and a second roll would take that skin straight back off. Hidden skins
      // count too: the hero list leaves them out but they still get installed.
      const rolled = randomizedGroupModIds(pools.map(({ group }) => group));
      const rolledHeroes = groupModsByHero(
        state.localMods.filter((mod) => rolled.has(mod.remoteId)),
        { includeExtras: false, hidden: new Set() },
      );
      const heroes = groupModsByHero(state.localMods, {
        includeExtras: false,
        hidden: new Set(Object.keys(state.hiddenHeroMods)),
      });
      const selection = {
        skins: state.randomizerSkins,
        defaultHeroes: state.randomizerDefaultHeroes,
      };
      for (const [hero, group] of heroes) {
        const pool = randomizerPool(hero, group, selection).filter(
          notFriendSkin,
        );
        if (
          !isRandomizedPool(pool) ||
          rolledHeroes.has(hero) ||
          wearsFriendSkin(group.activeSkins)
        ) {
          continue;
        }
        try {
          failed =
            !(await roll(pool, group.activeSkins, "skins", profile)) || failed;
        } catch (error) {
          logger
            .withMetadata({ hero })
            .withError(error)
            .error("Randomizing a hero failed");
          failed = true;
        }
      }
    }

    // Swaps skip their own manifest read; this one covers the whole roll,
    // failed swaps included, for the profile the roll installed into.
    await syncInstalledVpksFromManifest(profile.folder, profile.id);

    if (failed) {
      toast.warning(t("launch.randomizerFailed"));
    }
  }, [roll, t]);

  return { randomize };
};
