import { RuntimeError } from "@deadlock-mods/common/client-errors";
import { invoke } from "@tauri-apps/api/core";
import type { useModelConflictInstall } from "@/hooks/use-model-conflict-install";
import { invokeGuarded } from "@/lib/game-guard";
import i18n from "@/lib/i18n";
import { getModCoverImage } from "@/lib/mods/mod-images";
import { usePersistedStore } from "@/lib/store";
import type { SkinSetBuildResult } from "@/types/generated/SkinSetBuildResult";
import type { LocalMod } from "@/types/mods";
import type { ProfileId, VpkManifest } from "@/types/profiles";

type EnableMod = ReturnType<typeof useModelConflictInstall>["mutateAsync"];

export interface SkinSetProfileTarget {
  profileId: ProfileId;
  profileFolder: string | null;
}

export function captureActiveProfileTarget(): SkinSetProfileTarget {
  const store = usePersistedStore.getState();
  return {
    profileId: store.activeProfileId,
    profileFolder: store.getActiveProfile()?.folderName ?? null,
  };
}

export interface SkinSetDonorMetadata {
  images: string[];
  isNSFW: boolean;
}

/**
 * Derive deduplicated cover images and NSFW classification for a skin set
 * from its donor mods across all known profiles.
 */
export function deriveSkinSetDonorMetadata(
  build: SkinSetBuildResult,
  knownMods: readonly LocalMod[],
): SkinSetDonorMetadata {
  const donorMods = build.config.skins.flatMap((slot) => {
    if (!slot.modId) return [];
    const mod = knownMods.find(
      (item) => item.remoteId === slot.modId || item.id === slot.modId,
    );
    return mod ? [mod] : [];
  });
  const images = [
    ...new Set(
      donorMods.flatMap((mod) => {
        const cover = getModCoverImage(mod);
        return cover ? [cover] : [];
      }),
    ),
  ];
  const isNSFW = donorMods.some((mod) => mod.isNSFW);
  return { images, isNSFW };
}

/**
 * Install (or refresh) a built skin set in `target` like any local mod.
 * Resolves false if the active profile changed before installation or the user
 * backs out of a skin conflict.
 */
export async function installSkinSet(
  build: SkinSetBuildResult,
  enableMod: EnableMod,
  target: SkinSetProfileTarget,
  hero?: string,
): Promise<boolean> {
  if (usePersistedStore.getState().activeProfileId !== target.profileId) {
    return false;
  }
  const { profileId, profileFolder } = target;
  const existing = await invoke<VpkManifest>("get_profile_vpk_manifest", {
    profileFolder,
  });
  if (usePersistedStore.getState().activeProfileId !== profileId) {
    return false;
  }
  if (existing.mods[build.modId]) {
    await invokeGuarded("replace_mod_vpks", {
      modId: build.modId,
      sourceVpkPaths: [build.outputPath],
      installedVpks: null,
      profileFolder,
    });
  } else {
    await invokeGuarded("copy_local_mod_vpks", {
      modId: build.modId,
      profileFolder,
      isMap: false,
    });
  }
  const manifest = await invoke<VpkManifest>("get_profile_vpk_manifest", {
    profileFolder,
  });
  await usePersistedStore.getState().restoreModsFromManifest();
  let installed = manifest.mods[build.modId]?.enabled ?? false;
  if (!installed) {
    if (usePersistedStore.getState().activeProfileId !== profileId) {
      return false;
    }
    const mod = usePersistedStore
      .getState()
      .localMods.find((item) => item.remoteId === build.modId);
    if (!mod)
      throw new RuntimeError(
        `Skin set ${build.modId} is missing from the library`,
      );
    installed = (await enableMod({ mod, profileFolder })) !== null;
    await usePersistedStore.getState().restoreModsFromManifest();
  }
  const state = usePersistedStore.getState();
  const summary = build.config.skins.map((slot) => slot.label).join(" → ");
  const description = i18n.t("skinSets.modDescription", { skins: summary });
  const allKnownMods = [
    ...state.localMods,
    ...Object.values(state.profiles).flatMap((profile) => profile.mods),
  ];
  const { images, isNSFW } = deriveSkinSetDonorMetadata(build, allKnownMods);
  state.updateLocalModMetadata(
    build.modId,
    hero
      ? { name: build.config.name, description, hero, images, isNSFW }
      : { name: build.config.name, description, images, isNSFW },
  );
  return installed;
}

/**
 * Remove a skin set's installed VPKs from every profile before deleting its
 * shared store entry, so no profile keeps a VPK without its editable set.
 */
export async function uninstallSkinSet(modId: string) {
  const profiles = usePersistedStore.getState().getAllProfiles();
  let purgedAny = false;
  for (const profile of profiles) {
    const profileId = profile.id;
    const profileFolder = profile.folderName ?? null;
    const manifest = await invoke<VpkManifest>("get_profile_vpk_manifest", {
      profileFolder,
    });
    const entry = manifest.mods[modId];
    if (!entry) continue;
    await invokeGuarded("purge_mod", {
      modId,
      vpks: [...entry.currentVpks, ...entry.disabledVpks],
      profileFolder,
    });
    usePersistedStore.getState().removeMod(modId, profileId);
    purgedAny = true;
  }
  if (purgedAny) {
    await usePersistedStore.getState().restoreModsFromManifest();
  }
}

/** Skin mods of a set that are still enabled in `profileFolder` and would override it in game. */
export async function enabledSkinMods(
  modIds: string[],
  profileFolder: string | null,
) {
  const manifest = await invoke<VpkManifest>("get_profile_vpk_manifest", {
    profileFolder,
  });
  return modIds.filter((id) => manifest.mods[id]?.enabled);
}
