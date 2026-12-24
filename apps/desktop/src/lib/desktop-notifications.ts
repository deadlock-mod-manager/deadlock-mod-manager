import { invoke } from "@tauri-apps/api/core";
import {
  type DesktopNotification,
  DesktopNotifier,
} from "@/lib/desktop-notifier";
import { downloadManager } from "@/lib/download/manager";
import i18n from "@/lib/i18n";
import { createLogger } from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import { isGameRunning } from "@/lib/tauri-commands";
import { isWindowFocused } from "@/lib/window-focus";

const logger = createLogger("desktop-notifications");

const CHECK_INTERVAL_MS = 5_000;
/** Each check scans every process, so there are fewer while someone plays. */
const CHECK_INTERVAL_IN_GAME_MS = 30_000;
const LISTED_RESULTS = 3;

const summaryTitle = (count: number, failed: number) => {
  if (failed === 0) return i18n.t("desktopNotifications.finished", { count });
  if (failed === count) return i18n.t("desktopNotifications.failed", { count });
  return i18n.t("desktopNotifications.mixed", {
    finished: count - failed,
    failed,
  });
};

const summarize = (
  notifications: DesktopNotification[],
): DesktopNotification => {
  const failed = notifications.filter((notification) => notification.failed);
  const finished = notifications.filter((notification) => !notification.failed);
  const lines = [...failed, ...finished]
    .slice(0, LISTED_RESULTS)
    .map(({ title }) => title);
  const more = notifications.length - lines.length;
  if (more > 0)
    lines.push(i18n.t("desktopNotifications.more", { count: more }));
  return {
    title: summaryTitle(notifications.length, failed.length),
    body: lines.join("\n"),
  };
};

const notifier = new DesktopNotifier({
  isEnabled: () => usePersistedStore.getState().desktopNotificationsEnabled,
  isWindowFocused,
  isGameRunning: () =>
    isGameRunning().catch((error) => {
      logger.withError(error).warn("Could not check for Deadlock");
      return false;
    }),
  hasRunningDownloads: () => downloadManager.hasRunningDownloads(),
  summarize,
  send: ({ title, body }) =>
    invoke<void>("show_desktop_notification", { title, body }).catch(
      (error) => {
        logger.withError(error).warn("Could not show a desktop notification");
      },
    ),
  onWindowFocus: (listener) => {
    window.addEventListener("focus", listener);
    return () => window.removeEventListener("focus", listener);
  },
  wait: (isInGame) =>
    new Promise((resolve) =>
      setTimeout(
        resolve,
        isInGame ? CHECK_INTERVAL_IN_GAME_MS : CHECK_INTERVAL_MS,
      ),
    ),
});

/** Sends a system notification if the user wants them and is in another window. */
export const notifyDesktop = (notification: DesktopNotification) =>
  notifier.notify(notification);

export const withdrawDesktopNotification = (key: string) =>
  notifier.withdraw(key);
