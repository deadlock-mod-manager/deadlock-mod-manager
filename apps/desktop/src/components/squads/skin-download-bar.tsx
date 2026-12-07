import { Progress } from "@deadlock-mods/ui/components/progress";
import { useTranslation } from "react-i18next";
import type { SkinDownload } from "@/lib/squads/download-progress";
import { cn, formatSize } from "@/lib/utils";

type SkinDownloadBarProps = {
  download: SkinDownload;
  /** Left out where the skin is already named, or for several skins at once. */
  name?: string;
  className?: string;
};

export const SkinDownloadBar = ({
  download,
  name,
  className,
}: SkinDownloadBarProps) => {
  const { t } = useTranslation();
  const percent = Math.floor(download.percent);
  const progress =
    download.totalBytes > 0
      ? t("squads.member.download.progress", {
          percent,
          done: formatSize(download.doneBytes),
          total: formatSize(download.totalBytes),
        })
      : t("squads.member.download.percent", { percent });

  return (
    <div className={cn("flex w-full flex-col gap-1", className)}>
      <Progress
        className='h-1 rounded-full bg-white/[0.14] [&>div]:duration-200 [&>div]:ease-out'
        value={percent}
      />
      <span className='break-words text-muted-foreground text-xs tabular-nums'>
        {name
          ? t("squads.member.download.named", { name, progress })
          : t("squads.member.download.unnamed", { progress })}
      </span>
    </div>
  );
};
