import type { GameActivity } from "@deadlock-mods/shared";
import { invoke } from "@tauri-apps/api/core";
import type { AnalyzeAddonsResult } from "@/types/mods";
import type { ProfileVpkSnapshot } from "@/types/profiles";
import { BASE_URL } from "./api-client";
import logger from "./logger";
import { invokeGuarded } from "@/lib/game-guard";

export interface ServerPingTarget {
  id: string;
  address: string;
}

export interface ServerPingResult {
  id: string;
  latencyMs: number | null;
}

export const initializeApiUrl = async (apiUrl = BASE_URL): Promise<void> => {
  try {
    await invoke("set_api_url", { apiUrl });
  } catch (error) {
    logger.withError(error).error("Failed to set API URL in Rust backend");
  }
};

export const isGameRunning = async () => {
  return !!(await invoke("is_game_running"));
};

/** "unknown" while the game watcher is off or the console log is not written (no -condebug). */
export type GameActivitySnapshot = {
  phase: GameActivity["phase"] | "notRunning" | "unknown";
  heroKey: string | null;
};

export const getGameActivity = () =>
  invoke<GameActivitySnapshot>("get_game_activity");

export const backupGameInfo = async () => {
  return await invoke("backup_gameinfo");
};

export const restoreGameInfoBackup = async () => {
  return await invokeGuarded("restore_gameinfo_backup");
};

export const resetToVanilla = async () => {
  return await invokeGuarded<"api" | "backup">("reset_to_vanilla");
};

export const gameinfoCleanupRevision = () =>
  invoke<number | null>("gameinfo_cleanup_revision");

export const removeModSearchPaths = (expectedRevision: number) =>
  invoke<boolean>("remove_mod_search_paths", { expectedRevision });

export const validateGameInfoPatch = async (expectedVanilla: boolean) => {
  return await invoke("validate_gameinfo_patch", { expectedVanilla });
};

export const getGameInfoStatus = async () => {
  return await invoke("get_gameinfo_status");
};

export const gameinfoHasModPaths = () =>
  invoke<boolean>("gameinfo_has_mod_paths");

export const getInstalledBuildId = () =>
  invoke<number | null>("get_installed_build_id");

export const resyncProfileShards = (profileFolder: string | null) =>
  invokeGuarded<void>("resync_profile_shards", { profileFolder });

export const openGameInfoEditor = async () => {
  return await invoke("open_gameinfo_editor");
};

export const isAutoUpdateDisabled = async (): Promise<boolean> => {
  return await invoke("is_auto_update_disabled");
};

export const getRuntimeKind = async (): Promise<"wry" | "cef"> => {
  return await invoke("get_runtime_kind");
};

export const getUpdateChannel = () =>
  invoke<"stable" | "nightly">("get_update_channel");

export const getMachineUid = () => invoke<string | null>("get_machine_uid");

export const isFlatpak = async (): Promise<boolean> => {
  return await invoke("is_flatpak");
};

export const updateFlatpak = async (url: string): Promise<void> => {
  return await invoke("update_flatpak", { url });
};

export const pingServers = async (
  targets: ServerPingTarget[],
): Promise<ServerPingResult[]> => {
  return await invoke<ServerPingResult[]>("ping_servers", { targets });
};

export const analyzeLocalAddons = async (
  profileFolder: string | null = null,
): Promise<AnalyzeAddonsResult> => {
  return await invoke("analyze_local_addons", { profileFolder });
};

export const getProfileVpkSnapshot = (profileFolder: string | null) =>
  invoke<ProfileVpkSnapshot>("get_profile_vpk_snapshot", { profileFolder });

export const deleteProfileVpk = async (
  vpkName: string,
  profileFolder: string | null = null,
): Promise<void> => {
  return await invokeGuarded("delete_profile_vpk", { profileFolder, vpkName });
};

/** Moves an unmanaged VPK into the profile's `.dmm-quarantine` folder; returns its new path. */
export const quarantineProfileVpk = async (
  vpkName: string,
  profileFolder: string | null = null,
): Promise<string> =>
  await invokeGuarded("quarantine_profile_vpk", { profileFolder, vpkName });

export const showProfileVpkInFolder = async (
  vpkName: string,
  profileFolder: string | null = null,
): Promise<void> => {
  return await invoke("show_profile_vpk_in_folder", {
    profileFolder,
    vpkName,
  });
};
