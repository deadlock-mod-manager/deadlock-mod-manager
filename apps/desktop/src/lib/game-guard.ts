import { invoke } from "@tauri-apps/api/core";
import { isTauriError } from "@/types/tauri";
import logger from "./logger";
import { withWritableRecovery } from "./file-permissions";

/**
 * Operations that rename, move or delete files inside the game install. The
 * backend refuses them while Deadlock is running; going through here means the
 * user gets the warning dialog and can override it for a single call.
 */
export type GuardedCommand =
  | "install_mod"
  | "uninstall_mod"
  | "purge_mod"
  | "clear_mods"
  | "reorder_mods"
  | "reorder_mods_by_remote_id"
  | "batch_update_mods"
  | "swap_mod_options"
  | "switch_mod_download_variant"
  | "clear_all_mods_data"
  | "create_profile_folder"
  | "delete_profile_folder"
  | "switch_profile"
  | "delete_profile_vpk"
  | "quarantine_profile_vpk"
  | "import_profile_batch"
  | "restore_gameinfo_backup"
  | "reset_to_vanilla"
  | "create_server_addons_folder"
  | "delete_server_addons_folder"
  | "apply_server_gameinfo"
  | "restore_addons_backup"
  | "repair_mod_folder"
  | "copy_selected_vpks_from_archive"
  | "copy_local_mod_vpks"
  | "replace_mod_vpks"
  | "install_mod_fonts"
  | "resync_profile_shards"
  | "download_deadworks_content"
  | "perf_apply"
  | "perf_remove"
  | "perf_reapply"
  | "perf_restore_video_backup"
  | "perf_video_use_config";

export const isGameRunningError = (error: unknown): boolean =>
  isTauriError(error) && error.kind === "gameRunning";

type InvokeFn = <T>(
  command: string,
  args?: Record<string, unknown>,
) => Promise<T>;

export type GameGuardDeps = {
  invoke: InvokeFn;
  /** Resolves true when the user picked "continue anyway". */
  confirmOverride: () => Promise<boolean>;
};

/**
 * Runs a guarded command, and on a block asks the user before retrying. The
 * retry is armed with a one-shot backend override rather than by turning the
 * guard off, so the next operation is protected again.
 */
export const runGuarded = async <T>(
  deps: GameGuardDeps,
  command: GuardedCommand,
  args?: Record<string, unknown>,
): Promise<T> => {
  try {
    return await deps.invoke<T>(command, args);
  } catch (error) {
    if (!isGameRunningError(error)) throw error;
    if (!(await deps.confirmOverride())) throw error;
    // The token ties the permit to this retry, so another guarded call running
    // alongside it, even of the same command, cannot claim the confirmation.
    const guardPermit = await deps.invoke<string>(
      "allow_next_game_file_operation",
      { operation: command },
    );
    return await deps.invoke<T>(command, { ...args, guardPermit });
  }
};

type OverridePrompt = (command: GuardedCommand) => Promise<boolean>;

let overridePrompt: OverridePrompt | null = null;

/** Registered by the renderer that owns the confirmation dialog. */
export const setGameGuardPrompt = (prompt: OverridePrompt | null): void => {
  overridePrompt = prompt;
};

/** `refuseIfGameRunning`: a block stays a block instead of offering the override. */
export const invokeGuarded = <T>(
  command: GuardedCommand,
  args?: Record<string, unknown>,
  { refuseIfGameRunning = false }: { refuseIfGameRunning?: boolean } = {},
): Promise<T> =>
  withWritableRecovery(() =>
    runGuarded<T>(
      {
        invoke,
        confirmOverride: async () => {
          if (refuseIfGameRunning) return false;
          if (!overridePrompt) {
            logger.warn("No game guard prompt registered; keeping the block");
            return false;
          }
          return await overridePrompt(command);
        },
      },
      command,
      args,
    ),
  );

/**
 * Mirrors the user's setting into the backend, where the guard runs. Throws on
 * failure so the caller can keep the displayed setting truthful.
 */
export const applyGameGuardSetting = async (
  enabled: boolean,
): Promise<void> => {
  await invoke("set_game_file_guard", { enabled });
};
