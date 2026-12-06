import { Button } from "@deadlock-mods/ui/components/button";
import { Progress } from "@deadlock-mods/ui/components/progress";
import { RocketLaunchIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { RECEPTION_LINE_BUTTON } from "@/components/squads/prompt-button-classes";
import { useLaunchProgress } from "@/lib/launch-progress";
import { combineDownloads, skinDownload } from "@/lib/squads/download-progress";
import { usePersistedStore } from "@/lib/store";
import { formatSize } from "@/lib/utils";

type LaunchSquadDownloadProps = {
  remoteIds: readonly string[];
};

export const LaunchSquadDownload = ({
  remoteIds,
}: LaunchSquadDownloadProps) => {
  const { t } = useTranslation();
  const localMods = usePersistedStore((state) => state.localMods);
  const modProgress = usePersistedStore((state) => state.modProgress);
  const launchWithout = useLaunchProgress(
    (state) => state.launchWithoutSquadSkins,
  );
  const skins = remoteIds.map((remoteId) => {
    const mod = localMods.find((local) => local.remoteId === remoteId);
    return {
      name: mod?.name,
      download: skinDownload(mod, modProgress[remoteId]?.percentage),
    };
  });
  const total = combineDownloads(skins.map((skin) => skin.download));
  const percent = Math.floor(total.percent);
  const currentIndex = Math.max(
    0,
    skins.findIndex((skin) => skin.download.percent < 100),
  );
  const current = skins[currentIndex];

  return (
    <div
      aria-live='off'
      className='mt-5 flex w-full flex-col items-center gap-3.5 text-center'>
      <RocketLaunchIcon aria-hidden className='size-7 text-primary' />
      <p className='font-bold text-base leading-[1.21]'>
        {t("squads.redesign.f.launchDownload.title")}
      </p>
      {current?.name && (
        <p className='text-muted-foreground text-xs leading-[1.21]'>
          {skins.length > 1
            ? t("squads.redesign.f.launchDownload.oneOfSeveral", {
                name: current.name,
                index: currentIndex + 1,
                total: skins.length,
              })
            : t("squads.redesign.f.launchDownload.one", { name: current.name })}
        </p>
      )}
      <Progress
        aria-label={t("squads.redesign.f.launchDownload.title")}
        className='h-2 rounded-full bg-[#1E1A18] [&>div]:duration-200 [&>div]:ease-out'
        value={percent}
      />
      <p className='text-[11px] text-muted-foreground tabular-nums leading-[1.21]'>
        {total.totalBytes > 0
          ? t("squads.member.download.progress", {
              percent,
              done: formatSize(total.doneBytes),
              total: formatSize(total.totalBytes),
            })
          : t("squads.member.download.percent", { percent })}
      </p>
      <Button
        className={RECEPTION_LINE_BUTTON.outline}
        onClick={launchWithout}
        size='sm'
        variant='outline'>
        {t("launch.withoutSquadSkins")}
      </Button>
    </div>
  );
};
