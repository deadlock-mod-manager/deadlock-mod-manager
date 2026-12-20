import { Button } from "@deadlock-mods/ui/components/button";
import { Progress } from "@deadlock-mods/ui/components/progress";
import { RocketLaunchIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { squadButtonVariants } from "@/components/squads/squad-button-variants";
import { combineDownloads, skinDownload } from "@/lib/squads/download-progress";
import { useSquadsLaunchProgress } from "@/lib/squads/squads-launch-progress";
import { usePersistedStore } from "@/lib/store";
import { formatSize } from "@/lib/utils";

/** The friends' skins a launch waits for; nothing once no launch waits. */
export const LaunchSquadDownload = () => {
  const { t } = useTranslation();
  const localMods = usePersistedStore((state) => state.localMods);
  const modProgress = usePersistedStore((state) => state.modProgress);
  const remoteIds = useSquadsLaunchProgress((state) => state.wait?.remoteIds);
  const launchWithout = useSquadsLaunchProgress((state) => state.launchWithout);
  if (!remoteIds) return null;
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
        {t("squads.states.launchDownload.title")}
      </p>
      {current?.name && (
        <p className='text-muted-foreground text-xs leading-[1.21]'>
          {skins.length > 1
            ? t("squads.states.launchDownload.oneOfSeveral", {
                name: current.name,
                index: currentIndex + 1,
                total: skins.length,
              })
            : t("squads.states.launchDownload.one", { name: current.name })}
        </p>
      )}
      <Progress
        aria-label={t("squads.states.launchDownload.title")}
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
        className={squadButtonVariants({ size: "line", variant: "outline" })}
        onClick={launchWithout}
        size='sm'
        variant='outline'>
        {t("launch.withoutSquadSkins")}
      </Button>
    </div>
  );
};
