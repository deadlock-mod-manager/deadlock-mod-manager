import { useTranslation } from "react-i18next";
import { skinDownload } from "@/lib/squads/download-progress";
import { usePersistedStore } from "@/lib/store";
import { ModStatus } from "@/types/mods";
import { SkinDownloadBar } from "./skin-download-bar";

type MemberSkinDownloadProps = {
  remoteId: string;
};

/** Shown under a squad skin only while it downloads, extracts or goes on. */
export const MemberSkinDownload = ({ remoteId }: MemberSkinDownloadProps) => {
  const { t } = useTranslation();
  const mod = usePersistedStore((state) =>
    state.localMods.find((local) => local.remoteId === remoteId),
  );
  const percentage = usePersistedStore(
    (state) => state.modProgress[remoteId]?.percentage,
  );

  if (mod?.status === ModStatus.Installing) {
    return (
      <p className='pl-6 text-muted-foreground text-xs'>
        {t("squads.member.download.installing")}
      </p>
    );
  }
  if (
    mod?.status !== ModStatus.Downloading &&
    mod?.status !== ModStatus.Extracting
  ) {
    return null;
  }
  return (
    <SkinDownloadBar
      className='max-w-64 pl-6'
      download={skinDownload(mod, percentage)}
    />
  );
};
