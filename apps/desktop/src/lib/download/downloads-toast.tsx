import type { ModDto } from "@deadlock-mods/shared";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { ModToastCover } from "@/components/toasts/mod-toast-cover";
import { ModToastCovers } from "@/components/toasts/mod-toast-covers";
import type { ToastOutcome } from "@/components/toasts/toast-outcome-badge";
import { notifyDesktop } from "@/lib/desktop-notifications";
import { onDownloadDiscarded } from "@/lib/download/discarded-downloads";
import { downloadManager } from "@/lib/download/manager";
import i18n from "@/lib/i18n";
import { listModNames } from "@/lib/mods/list-mod-names";
import { usePersistedStore } from "@/lib/store";
import { findLocalMod } from "@/lib/store/selectors";
import { hideToastAction } from "@/lib/hide-toast-action";
import { ModStatus } from "@/types/mods";

const TOAST_ID = "downloads";
const VISIBLE_COVERS = 3;

interface FollowedDownload {
  mod: ModDto;
  /** An update of a mod that is on keeps its cover in color. */
  isOn: boolean;
  outcome?: "downloaded" | "failed";
  reason?: string;
  stopListening: () => void;
}

const statusOf = ({ mod }: FollowedDownload) =>
  findLocalMod(usePersistedStore.getState().localMods, mod.remoteId)?.status;

const isWaiting = ({ mod }: FollowedDownload) =>
  downloadManager.isWaiting({
    remoteId: mod.remoteId,
    status: ModStatus.Downloading,
  });

const covers = (downloads: FollowedDownload[], outcome?: ToastOutcome) => {
  const on = (index: number) => Number(downloads[index].isOn);
  return downloads.length === 1 ? (
    <ModToastCover mod={downloads[0].mod} on={on(0)} outcome={outcome} />
  ) : (
    <ModToastCovers
      mods={downloads.slice(0, VISIBLE_COVERS).map(({ mod }) => mod)}
      on={on}
      outcome={outcome}
    />
  );
};

/**
 * One toast for every download the user started: the mod being downloaded, then
 * how they all ended. Hiding it leaves the downloads alone.
 */
class DownloadsToast {
  private followed: FollowedDownload[] = [];
  private isHidden = false;
  private isShown = false;
  private isDownloadsPageOpen = false;
  private preparing = 0;
  private lastShown = "";
  private unsubscribe?: () => void;

  /** Call one of the results once the download ends. */
  follow(mod: ModDto, isOn = false) {
    this.forget(mod.remoteId);
    const download: FollowedDownload = {
      mod,
      isOn,
      stopListening: onDownloadDiscarded(mod.remoteId, () => {
        this.forget(mod.remoteId);
        this.sync();
      }),
    };
    this.followed.push(download);
    this.unsubscribe ??= usePersistedStore.subscribe(() => this.sync());
    this.sync();

    return {
      downloaded: () => {
        download.outcome = "downloaded";
        notifyDesktop({
          title: i18n.t("downloads.downloadComplete", { name: mod.name }),
          afterDownloads: true,
        });
        this.sync();
      },
      failed: (reason: string) => {
        download.outcome = "failed";
        download.reason = reason;
        notifyDesktop({
          title: i18n.t("downloads.downloadFailed", { name: mod.name }),
          body: reason,
          failed: true,
          afterDownloads: true,
        });
        this.sync();
      },
      cancelled: () => {
        this.forget(mod.remoteId);
        this.sync();
      },
    };
  }

  /** Keeps the toast back until every download of a batch is queued. */
  prepare() {
    this.preparing += 1;
    return () => {
      this.preparing -= 1;
      this.sync();
    };
  }

  /** The Downloads page shows the progress itself. */
  setDownloadsPageOpen(isOpen: boolean) {
    this.isDownloadsPageOpen = isOpen;
    this.sync();
  }

  private forget(modId: string) {
    this.followed = this.followed.filter((download) => {
      if (download.mod.remoteId !== modId) return true;
      download.stopListening();
      return false;
    });
  }

  private close() {
    if (this.isShown) toast.dismiss(TOAST_ID);
    this.isShown = false;
    this.lastShown = "";
  }

  private sync() {
    if (!this.unsubscribe) return;
    if (this.preparing > 0) {
      this.close();
      return;
    }
    // A paused download can stay for days, so the others don't wait for it.
    const running = this.followed.filter(
      (download) =>
        !download.outcome && statusOf(download) !== ModStatus.Paused,
    );
    if (running.length === 0) {
      this.settle();
    } else if (this.isHidden || this.isDownloadsPageOpen) {
      this.close();
    } else {
      this.showProgress(running);
    }
  }

  private showProgress(running: FollowedDownload[]) {
    const current =
      running.find((download) => !isWaiting(download)) ?? running[0];
    const done = this.followed.filter(({ outcome }) => outcome).length;
    const total = done + running.length;
    const percent = this.percentOf(current);
    const title = i18n.t("downloads.downloadingMod", {
      name: current.mod.name,
    });
    const description =
      total > 1
        ? i18n.t("myMods.batchUpdate.position", { current: done + 1, total })
        : this.describe(current, percent);

    const next = [title, description, percent].join("|");
    if (next === this.lastShown) return;
    this.lastShown = next;
    this.isShown = true;
    toast.loading(title, {
      id: TOAST_ID,
      description,
      progress: (done + percent / 100) / total,
      icon: covers([
        current,
        ...running.filter((download) => download !== current),
      ]),
      cancel: hideToastAction(() => {
        this.isHidden = true;
        this.isShown = false;
      }),
    });
  }

  private percentOf(download: FollowedDownload) {
    if (isWaiting(download)) return 0;
    if (statusOf(download) === ModStatus.Extracting) return 100;
    const { modProgress } = usePersistedStore.getState();
    return Math.round(modProgress[download.mod.remoteId]?.percentage ?? 0);
  }

  private describe(download: FollowedDownload, percentage: number) {
    if (isWaiting(download)) return i18n.t("mods.installToast.waiting");
    return statusOf(download) === ModStatus.Extracting
      ? i18n.t("mods.installToast.unpacking")
      : i18n.t("downloads.percentage", { percentage });
  }

  /** Nothing is running: shows how the finished ones ended. */
  private settle() {
    const ended = this.followed.filter(({ outcome }) => outcome);
    this.followed = this.followed.filter(({ outcome }) => !outcome);
    for (const { stopListening } of ended) stopListening();
    if (this.followed.length === 0) {
      this.unsubscribe?.();
      this.unsubscribe = undefined;
      this.isHidden = false;
    }
    if (ended.length === 0) {
      this.close();
      return;
    }
    this.isShown = false;
    this.lastShown = "";
    this.showResult(ended);
  }

  private showResult(ended: FollowedDownload[]) {
    const failed = ended.filter(({ outcome }) => outcome === "failed");
    const downloaded = ended.length - failed.length;
    const [first] = ended;
    if (failed.length === 0) {
      toast.success(
        ended.length === 1
          ? i18n.t("downloads.downloadComplete", { name: first.mod.name })
          : i18n.t("downloads.downloadedMods", { count: downloaded }),
        { id: TOAST_ID, icon: covers(ended, "success") },
      );
      return;
    }
    if (ended.length === 1) {
      toast.error(
        i18n.t("downloads.downloadFailed", { name: first.mod.name }),
        {
          id: TOAST_ID,
          description: first.reason,
          icon: covers(ended, "error"),
        },
      );
      return;
    }
    const description =
      failed.length === 1
        ? `${failed[0].mod.name}: ${failed[0].reason}`
        : listModNames(
            failed.map(({ mod }) => mod),
            i18n.t,
          );
    if (downloaded === 0) {
      toast.error(
        i18n.t("collections.download.downloadFailed", { count: failed.length }),
        { id: TOAST_ID, description, icon: covers(failed, "error") },
      );
      return;
    }
    toast.warning(
      i18n.t("downloads.someFailed", { downloaded, failed: failed.length }),
      { id: TOAST_ID, description, icon: covers(failed, "warning") },
    );
  }
}

export const downloadsToast = new DownloadsToast();
