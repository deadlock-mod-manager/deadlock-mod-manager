import type { ModDto } from "@deadlock-mods/shared";
import { toast } from "@deadlock-mods/ui/components/sonner";
import type { TFunction } from "i18next";
import { ModToastCover } from "@/components/toasts/mod-toast-cover";
import { ModToastCovers } from "@/components/toasts/mod-toast-covers";
import type { ToastOutcome } from "@/components/toasts/toast-outcome-badge";

const COVERS = 3;
const NAMED_MODS = 5;

/** Downloaded mods stay off until the user enables them, so their covers stay grey. */
const covers = (mods: ModDto[], outcome?: ToastOutcome) =>
  mods.length === 1 ? (
    <ModToastCover mod={mods[0]} on={0} outcome={outcome} />
  ) : (
    <ModToastCovers
      mods={mods.slice(0, COVERS)}
      on={() => 0}
      outcome={outcome}
    />
  );

/** One toast for a whole collection: finding the files, what was queued, and what went wrong. */
export const createCollectionDownloadToast = (
  id: string,
  mods: ModDto[],
  t: TFunction,
) => {
  const needsFileChoice: ModDto[] = [];
  const unavailable: ModDto[] = [];
  const failed: ModDto[] = [];
  let queued = 0;
  let isPrepared = false;
  let waitsForAnswer = false;

  const names = (listed: ModDto[]) => {
    const named = listed.slice(0, NAMED_MODS).map((mod) => mod.name);
    const more = listed.length - named.length;
    if (more > 0) named.push(t("collections.download.more", { count: more }));
    return named.join(", ");
  };

  const showSummary = () => {
    const params = (listed: ModDto[]) => ({
      count: listed.length,
      mods: names(listed),
    });
    const problems = [
      needsFileChoice.length > 0 &&
        t("collections.download.needsFileChoice", params(needsFileChoice)),
      unavailable.length > 0 &&
        t("collections.download.failed", params(unavailable)),
      failed.length > 0 &&
        t("collections.download.downloadFailedMods", params(failed)),
    ].filter((line) => line !== false);
    const title =
      queued > 0
        ? t("collections.download.queued", { count: queued })
        : t("collections.download.nothingQueued");

    if (problems.length === 0) {
      toast.success(title, { id, icon: covers(mods, "success") });
      return;
    }
    if (queued === 0 && needsFileChoice.length === 0) {
      toast.error(title, {
        id,
        description: problems.join(" "),
        icon: covers(unavailable, "error"),
      });
      return;
    }
    waitsForAnswer = needsFileChoice.length > 0;
    toast.warning(title, {
      id,
      description: problems.map((line) => (
        <span className='block' key={line}>
          {line}
        </span>
      )),
      icon: covers([...needsFileChoice, ...unavailable, ...failed], "warning"),
      duration: waitsForAnswer ? Number.POSITIVE_INFINITY : undefined,
      onDismiss: () => {
        waitsForAnswer = false;
      },
    });
  };

  return {
    preparing: (done: number) =>
      toast.loading(
        t("collections.download.preparing", { done, total: mods.length }),
        {
          id,
          icon: covers(mods.slice(done)),
          progress: done / mods.length,
        },
      ),
    queued: () => {
      queued += 1;
    },
    needsFileChoice: (mod: ModDto) => needsFileChoice.push(mod),
    unavailable: (mod: ModDto) => unavailable.push(mod),
    finish: () => {
      isPrepared = true;
      showSummary();
    },
    /** A queued download failed, possibly long after the summary closed. */
    downloadFailed: (mod: ModDto, reason: string) => {
      failed.push(mod);
      if (!isPrepared) return;
      if (waitsForAnswer) {
        showSummary();
        return;
      }
      toast.error(
        t("collections.download.downloadFailed", { count: failed.length }),
        {
          id,
          description:
            failed.length === 1 ? `${mod.name}: ${reason}` : names(failed),
          icon: covers(failed, "error"),
        },
      );
    },
  };
};
