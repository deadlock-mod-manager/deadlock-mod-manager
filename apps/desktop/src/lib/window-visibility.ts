import { getCurrentWindow } from "@tauri-apps/api/window";
import { createLogger } from "@/lib/logger";

const logger = createLogger("window-visibility");

/**
 * Hiding to the tray and minimizing are native window changes that
 * tauri-runtime-cef does not pass on to the page. Only Windows builds hide the
 * page along with the window, so elsewhere `document.visibilityState` can still
 * read visible. A failed window query counts as visible.
 */
export const isWindowVisible = async (): Promise<boolean> => {
  if (document.visibilityState === "hidden") return false;
  const appWindow = getCurrentWindow();
  try {
    const [visible, minimized] = await Promise.all([
      appWindow.isVisible(),
      appWindow.isMinimized(),
    ]);
    return visible && !minimized;
  } catch (error) {
    logger.withError(error).warn("Could not read the window's visibility");
    return true;
  }
};
