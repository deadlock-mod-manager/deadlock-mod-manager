import { invoke } from "@tauri-apps/api/core";
import { isGameRunning } from "@/lib/tauri-commands";

export const SILENT_LAUNCH_REQUESTED_EVENT = "silent-launch-requested";

// random music https://open.spotify.com/track/3SBhQh5X7tO8ejCMUdjSRu
let launching = false;
let revealed = false;

export const revealWindow = async (): Promise<void> => {
  revealed = (await invoke<boolean>("reveal_main_window")) || revealed;
};

export const revealForPrompt = async (): Promise<void> => {
  if (launching) await revealWindow();
};

export const takeSilentLaunch = (): Promise<boolean> =>
  invoke<boolean>("take_silent_launch");

export const getSilentLaunchOption = (): Promise<string | null> =>
  invoke<string | null>("get_silent_launch_option");

// the window stays up only when the game did not start
export const runSilentLaunch = async (
  launch: () => Promise<void>,
): Promise<void> => {
  launching = true;
  revealed = false;
  try {
    await launch();
  } finally {
    launching = false;
    await invoke("cancel_silent_launch");
    if (!(await isGameRunning())) {
      await revealWindow();
    } else if (revealed) {
      await invoke("hide_main_window");
    }
  }
};
