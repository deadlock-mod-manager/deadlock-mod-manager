import type { ToastPosition } from "@/types/toast";

export const DEFAULT_TOAST_POSITION: ToastPosition = "top-center";

/** In reading order, as the position setting lays them out. */
export const TOAST_POSITIONS: readonly ToastPosition[] = [
  "top-left",
  "top-center",
  "top-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
];
