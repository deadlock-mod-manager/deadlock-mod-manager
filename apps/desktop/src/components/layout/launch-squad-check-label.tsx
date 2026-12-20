import { useTranslation } from "react-i18next";
import { useSquadsLaunchProgress } from "@/lib/squads/squads-launch-progress";

export const LaunchSquadCheckLabel = () => {
  const { t } = useTranslation();
  const skins = useSquadsLaunchProgress((state) => state.skins);
  return t(`squadStatus.launch.${skins?.kind ?? "checking"}`, {
    count: skins?.kind === "placed" ? skins.count : 0,
  });
};
