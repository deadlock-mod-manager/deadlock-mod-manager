import { useTranslation } from "react-i18next";
import { useGameRunning } from "@/hooks/use-mod-health";
import { usePersistedStore } from "@/lib/store";

/** Why a crosshair can't be applied right now, or null when it can. */
export const useCrosshairApplyBlocker = () => {
  const { t } = useTranslation();
  const crosshairsEnabled = usePersistedStore(
    (state) => state.crosshairsEnabled,
  );
  const gameRunning = useGameRunning();
  if (!crosshairsEnabled) return t("crosshairs.pausedDescription");
  return gameRunning ? t("crosshairs.stopGameBeforeChange") : null;
};
