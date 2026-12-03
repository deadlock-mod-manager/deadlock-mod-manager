import { RuntimeError } from "@deadlock-mods/common/client-errors";
import { invoke } from "@tauri-apps/api/core";
import type { useModelConflictInstall } from "@/hooks/use-model-conflict-install";
import { invokeGuarded } from "@/lib/game-guard";
import i18n from "@/lib/i18n";
import { getModCoverImage } from "@/lib/mods/mod-images";
import { usePersistedStore } from "@/lib/store";
import type { SkinSetBuildResult } from "@/types/generated/SkinSetBuildResult";
import type { VpkManifest } from "@/types/profiles";

type EnableMod = ReturnType<typeof useModelConflictInstall>["mutateAsync"];

/**
 * Install (or refresh) a built skin set in the active profile like any local
 * mod. Resolves false if the user backs out of a skin conflict.
 */
export async function installSkinSet(
  build: SkinSetBuildResult,
  enableMod: EnableMod,
  hero?: string,
): Promise<boolean> {
  const store = usePersistedStore.getState();
  const profileFolder = store.getActiveProfile()?.folderName ?? null;
  const existing = await invoke<VpkManifest>("get_profile_vpk_manifest", {
    profileFolder,
  });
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
  const images = [
    ...new Set(
      build.config.skins.flatMap((slot) => {
        if (!slot.modId) return [];
        const mod = state.localMods.find(
          (item) => item.remoteId === slot.modId || item.id === slot.modId,
        );
        const cover = mod ? getModCoverImage(mod) : undefined;
        return cover ? [cover] : [];
      }),
    ),
  ];
  state.updateLocalModMetadata(
    build.modId,
    hero
      ? { name: build.config.name, description, hero, images }
      : { name: build.config.name, description, images },
  );
  return installed;
}

/** Remove a skin set's installed VPKs from the active profile before deleting its store entry. */
export async function uninstallSkinSet(modId: string) {
  const store = usePersistedStore.getState();
  const profileFolder = store.getActiveProfile()?.folderName ?? null;
  const manifest = await invoke<VpkManifest>("get_profile_vpk_manifest", {
    profileFolder,
  });
  const entry = manifest.mods[modId];
  if (entry) {
    await invokeGuarded("purge_mod", {
      modId,
      vpks: [...entry.currentVpks, ...entry.disabledVpks],
      profileFolder,
    });
    usePersistedStore.getState().removeMod(modId);
    await usePersistedStore.getState().restoreModsFromManifest();
  }
}

/** Skin mods of a set that are still enabled and would override it in game. */
export async function enabledSkinMods(modIds: string[]) {
  const profileFolder =
    usePersistedStore.getState().getActiveProfile()?.folderName ?? null;
  const manifest = await invoke<VpkManifest>("get_profile_vpk_manifest", {
    profileFolder,
  });
  return modIds.filter((id) => manifest.mods[id]?.enabled);
}
