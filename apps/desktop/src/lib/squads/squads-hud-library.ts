import { invoke } from "@tauri-apps/api/core";
import { isSquadsHud } from "@/lib/constants";
import { launchHoldsReception, useLaunchProgress } from "@/lib/launch-progress";
import logger from "@/lib/logger";
import { type State, usePersistedStore } from "@/lib/store";
import { getProfileVpkSnapshot, isGameRunning } from "@/lib/tauri-commands";
import type { SquadsHudCheck } from "@/types/generated/SquadsHudCheck";
import { type LocalMod, ModStatus } from "@/types/mods";
import type { ModProfile, ProfileId } from "@/types/profiles";
import { nextMatchSkinsOn } from "./active-sync-server";

// Unasked work opens no dialog: the backend's game guard refuses while the
// game runs, and callers check first.

/** Next-match skins are on and the user has not turned the icon HUD off. */
export const squadsHudWanted = (state: State): boolean =>
  nextMatchSkinsOn(state) && state.squadsIconHud;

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
 * know the game is closed. Writes nothing when no profile has it. False when
 * a copy could not be removed.
 */
const removeSquadsHudFromProfiles = async (): Promise<boolean> => {
  let removedAll = true;
  const state = usePersistedStore.getState();
  for (const profile of Object.values(state.profiles)) {
    for (const mod of libraryOf(state, profile).filter(isSquadsHud)) {
      await purgeSquadsHud(mod, profile.folderName, profile.id).catch(
        (error) => {
          removedAll = false;
          logger
            .withMetadata({ profileId: profile.id })
            .withError(error)
            .warn("Could not remove the Squads icon HUD");
        },
      );
    }
  }
  return removedAll;
};

/**
 * Takes the icon HUD out of every profile once next-match skins are off.
 * While the game runs nothing is written; it comes out once the game closes.
 * A failed game probe still tries, and the backend refuses if the game runs.
 */
export const removeSquadsHud = async (): Promise<void> => {
  if ((await isGameRunning().catch(() => null)) === true) return;
  await removeSquadsHudFromProfiles();
};

/**
 * The HUD only loads for the DMM launch that checked it. Set at startup and
 * when the game closes; a launch preparing the HUD clears it.
 */
let closeCleanupPending = true;

export const scheduleSquadsHudCleanup = () => {
  closeCleanupPending = true;
};

/** Launch preparation owns the HUD until the game it starts closes. */
export const claimSquadsHudForLaunch = () => {
  closeCleanupPending = false;
};

/**
 * After the game closes or the app starts, takes the icon HUD out of every
 * profile, so a launch from Steam never loads a layout a game update made
 * stale. Also takes it out whenever it is not wanted. Waits while a launch
 * runs, and retries on the next call when a copy could not be removed. A
 * failed game probe still tries, and the backend refuses if the game runs.
 */
export const cleanUpSquadsHud = async (): Promise<void> => {
  const state = usePersistedStore.getState();
  if (!closeCleanupPending && squadsHudWanted(state)) return;
  if (launchHoldsReception(useLaunchProgress.getState())) return;
  if ((await isGameRunning().catch(() => null)) === true) return;
  if (await removeSquadsHudFromProfiles()) closeCleanupPending = false;
};

/**
 * For a launch that skips launch preparation: turns the icon HUD off in the
 * active profile unless it is wanted and the game's HUD layout is the one it
 * was built from. Throws when it could not turn it off.
 */
export const keepStaleSquadsHudOut = async (
  profileFolder: string | null,
): Promise<void> => {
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
    if (check?.base === "current" && check.libraryCopyCurrent) continue;
    await disableSquadsHud(mod, profileFolder);
  }
};
