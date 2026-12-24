import type { ModDto } from "@deadlock-mods/shared";
import { toast } from "@deadlock-mods/ui/components/sonner";
import type { TFunction } from "i18next";
import { ModToastCover } from "@/components/toasts/mod-toast-cover";
import { ModToastCovers } from "@/components/toasts/mod-toast-covers";
import type { ToastOutcome } from "@/components/toasts/toast-outcome-badge";
import { listModNames } from "@/lib/mods/list-mod-names";

const COVERS = 3;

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
  let queued = 0;

  const finish = () => {
    const params = (listed: ModDto[]) => ({
      count: listed.length,
      mods: listModNames(listed, t),
    });
    const problems = [
      needsFileChoice.length > 0 &&
        t("collections.download.needsFileChoice", params(needsFileChoice)),
      unavailable.length > 0 &&
        t("collections.download.failed", params(unavailable)),
    ].filter((line) => line !== false);
    const title =
      queued > 0
        ? t("collections.download.queued", { count: queued })
        : t("collections.download.nothingQueued");

    if (problems.length === 0) {
      // The toast that follows the downloads takes over.
      if (queued > 0) toast.dismiss(id);
      else toast.info(title, { id, icon: covers(mods) });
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
    toast.warning(title, {
      id,
      description: problems.map((line) => (
        <span className='block' key={line}>
          {line}
        </span>
      )),
      icon: covers([...needsFileChoice, ...unavailable], "warning"),
      duration:
        needsFileChoice.length > 0 ? Number.POSITIVE_INFINITY : undefined,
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
    finish,
  };
};
