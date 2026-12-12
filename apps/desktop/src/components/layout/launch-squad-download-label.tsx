import { useTranslation } from "react-i18next";
import { useSquadsLaunchProgress } from "@/lib/squads/squads-launch-progress";

export const LaunchSquadDownloadLabel = () => {
  const { t } = useTranslation();
  const download = useSquadsLaunchProgress((state) => state.download);
  return t("launch.steps.downloadingSquadSkins", download);
};
