import { toast } from "@deadlock-mods/ui/components/sonner";
import { openUrl } from "@tauri-apps/plugin-opener";
import { relaunch } from "@tauri-apps/plugin-process";
import { AppUpdateCopyDetails } from "@/components/layout/app-update-copy-details";
import {
  type AppUpdate,
  AppUpdateError,
  type UpdateContext,
} from "@/lib/app-updates";
import { APP_UPDATE_TOAST_ID, GITHUB_REPO } from "@/lib/constants";
import i18n from "@/lib/i18n";
import { createLogger } from "@/lib/logger";
import type { AppUpdateProgress } from "@/types/app-update";

const logger = createLogger("app-update-notifications");

const FAILURES = {
  "check-failed": {
    title: "update.checkFailed",
    guidance: "update.checkFailedGuidance",
  },
  "missing-target": {
    title: "update.missingTarget",
    guidance: "update.missingTargetGuidance",
  },
  "install-failed": {
    title: "update.installFailed",
    guidance: "update.installFailedGuidance",
  },
};

const PROGRESS_TITLES = {
  downloading: "update.downloading",
  installing: "update.installingUpdate",
};

const releasesUrl = (context: UpdateContext | null | undefined) => {
  if (!context) return `${GITHUB_REPO}/releases`;
  return context.channel === "nightly"
    ? `${GITHUB_REPO}/releases/tag/nightly`
    : `${GITHUB_REPO}/releases/latest`;
};

const openDownloads = async (error: Error | null, url: string) => {
  try {
    await openUrl(url);
    toast.dismiss(APP_UPDATE_TOAST_ID);
  } catch (openError) {
    logger.withError(openError).error("Failed to open manual update downloads");
    showFailure(error, "update.openDownloadsFailed");
  }
};

export const showAppUpdateAvailable = (
  update: AppUpdate,
  onInstall: () => void,
) => {
  toast.info(i18n.t("update.available"), {
    id: APP_UPDATE_TOAST_ID,
    description: i18n.t("update.readyToInstall", { version: update.version }),
    duration: Number.POSITIVE_INFINITY,
    action: {
      label: i18n.t("about.installUpdate"),
      onClick: (event) => {
        // The same toast goes on to show the download.
        event.preventDefault();
        onInstall();
      },
    },
  });
};

export const showAppUpdateProgress = ({ step, share }: AppUpdateProgress) => {
  toast.loading(i18n.t(PROGRESS_TITLES[step]), {
    id: APP_UPDATE_TOAST_ID,
    description: i18n.t("update.restartsWhenDone"),
    progress: share,
  });
};

/** The update is in place, but the app could not restart into it. */
export const showAppUpdateRestart = () => {
  toast.warning(i18n.t("update.restartNeeded"), {
    id: APP_UPDATE_TOAST_ID,
    description: i18n.t("update.restartNeededGuidance"),
    duration: Number.POSITIVE_INFINITY,
    action: {
      label: i18n.t("update.restart"),
      onClick: (event) => {
        event.preventDefault();
        relaunch().catch((error) => {
          logger.withError(error).error("Failed to restart after an update");
        });
      },
    },
  });
};

const showFailure = (
  error: Error | null,
  descriptionKey?: "update.openDownloadsFailed",
) => {
  const failure = error instanceof AppUpdateError ? error : null;
  const phase = failure?.phase ?? "check-failed";
  const { title, guidance } = FAILURES[phase];
  const show = phase === "missing-target" ? toast.warning : toast.error;
  show(i18n.t(title), {
    id: APP_UPDATE_TOAST_ID,
    description: i18n.t(descriptionKey ?? guidance),
    duration: Number.POSITIVE_INFINITY,
    action: {
      label: i18n.t("update.viewDownloads"),
      onClick: (event) => {
        event.preventDefault();
        void openDownloads(error, releasesUrl(failure?.context));
      },
    },
    cancel: failure ? <AppUpdateCopyDetails failure={failure} /> : undefined,
  });
};

export const showAppUpdateError = (error: Error | null) => showFailure(error);
