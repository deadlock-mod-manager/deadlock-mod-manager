import { platform } from "@tauri-apps/plugin-os";
import type { State } from "@/lib/store";

export const nextMatchSkinsSupported = () => platform() === "windows";

export const nextMatchSkinsOn = (state: Pick<State, "hotSwapEnabled">) =>
  state.hotSwapEnabled && nextMatchSkinsSupported();
