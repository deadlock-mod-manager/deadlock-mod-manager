import type {
  SwapProfile,
  useUnattendedModSwap,
} from "@/hooks/use-unattended-mod-swap";
import { isFeatureEnabled } from "@/lib/features";
import { currentFinding } from "@/lib/launch-health/outdated-mods";
import { groupModsByHero, isSelectableStatus } from "@/lib/mods/hero-mods";
import { resolveLocalModHero } from "@/lib/mods/hero-resolution";
import { applyHeroSelection } from "@/lib/mods/hero-selection";
import { rollsOnLaunch } from "@/lib/mods/hero-shuffle";
import type { HeroGroups } from "@/lib/mods/hero-shuffle.types";
import type { OwnSkinsResult } from "@/lib/mods/own-skins.types";
import { dependentsOf, silentFileTree } from "@/lib/mods/silent-file-tree";
import { mayTouchProfile } from "@/lib/squads/profile-gate";
import { friendPlacedModIds } from "@/lib/squads/provenance";
import { type State, usePersistedStore } from "@/lib/store";
import type { LocalMod, ModFileTree } from "@/types/mods";
import type { ProfileId } from "@/types/profiles";

/** Turning Hero Skins off hides Shuffle, so it stops rolling too. */
export const shuffleRuns = (state: State): boolean =>
  state.skinRandomizerEnabled && isFeatureEnabled(state, "skins");

export const heroGroupsOf = (
  state: Pick<State, "localMods" | "hiddenHeroMods">,
): HeroGroups =>
  groupModsByHero(state.localMods, {
    includeExtras: false,
    hidden: new Set(Object.keys(state.hiddenHeroMods)),
  });

/** Heroes Shuffle no longer rolls that still wear what it left on them. */
export const heroesToRestore = (state: State): string[] => {
  const groups = heroGroupsOf(state);
  return Object.keys(state.ownSkins[state.activeProfileId] ?? {}).filter(
    (hero) => {
      const group = groups.get(hero);
      return (
        !group || !shuffleRuns(state) || !rollsOnLaunch(hero, group, state)
      );
    },
  );
};

/**
 * The saved skins that go back on the hero. One whose files are known to crash
 * the game stays off once it is off.
 */
export const ownSkinsToWear = (
  state: State,
  profileId: ProfileId,
  hero: string,
): LocalMod[] => {
  const saved = state.ownSkins[profileId]?.[hero] ?? [];
  const { skins = [], activeSkins = [] } = heroGroupsOf(state).get(hero) ?? {};
  return skins.filter(
    (mod) =>
      saved.includes(mod.remoteId) &&
      (activeSkins.includes(mod) ||
        !currentFinding(state.outdatedMods[mod.remoteId], mod)),
  );
};

/** A skin the user turns on by hand is their pick now, unless Shuffle rolls the hero anyway. */
export const replaceOwnSkinsWith = (mod: LocalMod) => {
  const state = usePersistedStore.getState();
  const { hero } = resolveLocalModHero(mod);
  if (hero && heroesToRestore(state).includes(hero)) {
    state.dropOwnSkins(state.activeProfileId, hero);
  }
};

/**
 * Puts back what the user wore before Shuffle. The record goes only once that
 * worked, so a hero that failed is tried again at the next modded launch.
 */
export const restoreOwnSkins = async (
  {
    uninstallMod,
    installMod,
  }: Pick<
    ReturnType<typeof useUnattendedModSwap>,
    "uninstallMod" | "installMod"
  >,
  profile: SwapProfile,
  hero: string,
): Promise<OwnSkinsResult> => {
  const state = usePersistedStore.getState();
  const mayChange = () =>
    mayTouchProfile(usePersistedStore.getState(), profile.id, false);
  if (!mayChange()) return "stopped";
  const saved = state.ownSkins[profile.id]?.[hero];
  if (!saved) return "restored";

  const group = heroGroupsOf(state).get(hero);
  const active = group?.activeSkins ?? [];
  const own = ownSkinsToWear(state, profile.id, hero);
  const locked = friendPlacedModIds(
    state.friendSkinRecords.filter((record) => record.profileId === profile.id),
  );
  const waits = state.localMods.some(
    (mod) => saved.includes(mod.remoteId) && !isSelectableStatus(mod.status),
  );
  if (waits || active.some((mod) => locked.has(mod.remoteId))) return "skipped";
  const leaving = active.filter((mod) => !saved.includes(mod.remoteId));
  if (dependentsOf(leaving, state.localMods).length > 0) return "failed";

  // Read before anything comes off, so a skin that needs the user leaves the
  // hero as it is.
  const trees = new Map<string, ModFileTree>();
  for (const mod of own) {
    if (active.includes(mod)) continue;
    const tree = await silentFileTree(mod, profile.manifest).catch(() => null);
    if (!tree) return "failed";
    trees.set(mod.remoteId, tree);
  }

  const result = await applyHeroSelection(active, own, {
    uninstall: async (mod) => mayChange() && uninstallMod(mod, profile),
    install: async (mod) => {
      const tree = trees.get(mod.remoteId);
      return (
        tree !== undefined &&
        mayChange() &&
        installMod(
          mod,
          tree,
          {
            analyticsEntryPoint: "skins",
            analyticsOperationKind: "enable",
            deferVpkSync: true,
            // The user wore these together, so a file they share is no reason to stop.
            keepBothWith: saved.filter((id) => id !== mod.remoteId),
          },
          profile,
        )
      );
    },
  });
  if (result === "aborted") return mayChange() ? "failed" : "stopped";
  usePersistedStore.getState().dropOwnSkins(profile.id, hero);
  return "restored";
};
