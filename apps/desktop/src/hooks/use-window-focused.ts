import { useSyncExternalStore } from "react";
import { isWindowFocused, subscribeWindowFocus } from "@/lib/window-focus";

export const useWindowFocused = (): boolean =>
  useSyncExternalStore(subscribeWindowFocus, isWindowFocused);
