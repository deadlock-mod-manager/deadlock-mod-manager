import { Button } from "@deadlock-mods/ui/components/button";
import { useTranslation } from "react-i18next";
import { SkinDownloadBar } from "@/components/squads/skin-download-bar";
import { useLaunchProgress } from "@/lib/launch-progress";
import { combineDownloads, skinDownload } from "@/lib/squads/download-progress";
import { usePersistedStore } from "@/lib/store";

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
  const [only] = skins;

  return (
    <div
      aria-live='off'
      className='mt-4 flex w-full flex-col items-center gap-2'>
      <SkinDownloadBar
        download={
          skins.length === 1 && only
            ? only.download
            : combineDownloads(skins.map((skin) => skin.download))
        }
        name={skins.length === 1 ? only?.name : undefined}
      />
      <Button onClick={launchWithout} size='sm' variant='ghost'>
        {t("launch.withoutSquadSkins")}
      </Button>
    </div>
  );
};
