import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { isSquadsHud } from "@/lib/constants";
import { launchHoldsReception, useLaunchProgress } from "@/lib/launch-progress";
import logger from "@/lib/logger";
import { nextMatchSkinsOn } from "@/lib/next-match-skins";
import { type State, usePersistedStore } from "@/lib/store";
import { getProfileVpkSnapshot, isGameRunning } from "@/lib/tauri-commands";
import type { SquadsHudCheck } from "@/types/generated/SquadsHudCheck";
import { type LocalMod, ModStatus } from "@/types/mods";
import type { ModProfile, ProfileId } from "@/types/profiles";

// Unasked work opens no dialog: the backend's game guard refuses while the
// game runs, and callers check first.

export const squadsHudWanted = (state: State): boolean =>
  nextMatchSkinsOn(state) && state.squadsIconHud;

// An enabled copy in the library can still lose to another HUD at launch.
export const usePortraitHudSession = create<{ profileId: ProfileId | null }>()(
  () => ({ profileId: null }),
);

export const usePortraitHudActive = (): boolean => {
  const profileId = usePersistedStore((state) => state.activeProfileId);
  return usePortraitHudSession((session) => session.profileId === profileId);
};

export const recordPortraitHud = (
  profileId: ProfileId,
  { mods, unmanaged }: SquadsHudCheck["hudMods"],
) => {
  const active = mods.length + unmanaged.length === 0;
  usePortraitHudSession.setState({ profileId: active ? profileId : null });
  return active;
};

/** Every copy of the icon HUD in the active profile's library. */
export const squadsHudsInLibrary = (): LocalMod[] =>
  usePersistedStore.getState().localMods.filter(isSquadsHud);

/**
 * Whether the profile's manifest has mod `id` enabled, which is what the game
 * loads. A manifest that can't be read counts as enabled, so callers still
 * turn the HUD off.
 */
export const enabledInManifest = (
  profileFolder: string | null,
  id: string,
): Promise<boolean> =>
  getProfileVpkSnapshot(profileFolder).then(
    ({ manifest }) => manifest.mods[id]?.enabled === true,
    (error) => {
      logger
        .withError(error)
        .warn("Could not read the profile manifest for the icon HUD");
      return true;
    },
  );

/** Takes the icon HUD out of one profile and its library. */
export const purgeSquadsHud = async (
  mod: LocalMod,
  profileFolder: string | null,
  profileId: ProfileId,
) => {
  await invoke("purge_mod", {
    modId: mod.remoteId,
    vpks: mod.status === ModStatus.Installed ? (mod.installedVpks ?? []) : [],
    profileFolder,
  });
  usePersistedStore.getState().removeMod(mod.remoteId, profileId);
};

/** Turns the icon HUD off in the active profile, keeping it in the library. */
export const disableSquadsHud = async (
  mod: LocalMod,
  profileFolder: string | null,
) => {
  await invoke("uninstall_mod", {
    modId: mod.remoteId,
    vpks: mod.installedVpks ?? [],
    profileFolder,
  });
  const store = usePersistedStore.getState();
  store.setModStatus(mod.remoteId, ModStatus.Downloaded);
  store.setModEnabledInCurrentProfile(mod.remoteId, false);
};

const libraryOf = (state: State, profile: ModProfile): LocalMod[] =>
  profile.id === state.activeProfileId ? state.localMods : profile.mods;

/**
 * Takes every copy of the icon HUD out of every profile, for callers that
 * know the game is closed. Writes nothing when no profile has it.
 */
const removeSquadsHudFromProfiles = async (attempt: number): Promise<void> => {
  const state = usePersistedStore.getState();
  for (const profile of Object.values(state.profiles)) {
    for (const mod of libraryOf(state, profile).filter(isSquadsHud)) {
      if (useLaunchProgress.getState().attempt !== attempt) return;
      await purgeSquadsHud(mod, profile.folderName, profile.id).catch(
        (error) => {
          logger
            .withMetadata({ profileId: profile.id })
            .withError(error)
            .warn("Could not remove the Squads icon HUD");
        },
      );
    }
  }
};

/**
 * A new launch can begin during the game probe or while another profile's
 * HUD is being removed. Its own preparation takes over from that point.
 * A failed game probe still tries, and the backend refuses if the game runs.
 */
export const removeSquadsHud = async (): Promise<void> => {
  const { attempt } = useLaunchProgress.getState();
  if ((await isGameRunning().catch(() => null)) === true) return;
  if (useLaunchProgress.getState().attempt !== attempt) return;
  usePortraitHudSession.setState({ profileId: null });
  await removeSquadsHudFromProfiles(attempt);
};

/**
 * The HUD only loads for the DMM launch that checked it: whenever no launch
 * runs and the game is closed, takes it out of every profile, so a launch from
 * Steam never loads a layout a game update made stale.
 */
export const cleanUpSquadsHud = async (): Promise<void> => {
  if (launchHoldsReception(useLaunchProgress.getState())) return;
  await removeSquadsHud();
};

/** Taking the icon HUD off by hand stops launches adding it back. */
export const noteSquadsHudTurnedOff = (mod: LocalMod): void => {
  if (isSquadsHud(mod)) usePersistedStore.getState().setSquadsIconHud(false);
};

/**
 * For a launch that skips launch preparation: turns the icon HUD off in the
 * active profile unless it is wanted and the game's HUD layout is the one it
 * was built from. Throws when it could not turn it off.
 */
export const keepStaleSquadsHudOut = async (
  profileFolder: string | null,
): Promise<void> => {
  usePortraitHudSession.setState({ profileId: null });
  const { activeProfileId } = usePersistedStore.getState();
  for (const mod of squadsHudsInLibrary()) {
    if (!(await enabledInManifest(profileFolder, mod.remoteId))) continue;
    const check = squadsHudWanted(usePersistedStore.getState())
      ? await invoke<SquadsHudCheck>("check_squads_hud", {
          profileFolder,
          modId: mod.remoteId,
        }).catch((error) => {
          logger.withError(error).warn("Could not check the Squads icon HUD");
          return null;
        })
      : null;
    if (check?.base === "current" && check.libraryCopyCurrent) {
      recordPortraitHud(activeProfileId, check.hudMods);
      continue;
    }
    await disableSquadsHud(mod, profileFolder);
  }
};
