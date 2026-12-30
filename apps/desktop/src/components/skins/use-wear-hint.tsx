import { ArrowLeftRight, Info, Shirt } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import type { HintLineProps } from "@/components/skins/hint-line";
import { useOwnSkinsWaiting } from "@/components/skins/use-own-skins-waiting";
import type { SkinPicker } from "@/components/wardrobe/use-skin-picker";
import { useGameRunning } from "@/hooks/use-mod-health";
import { useProfileConflicts } from "@/hooks/use-profile-conflicts";
import type { HeroModGroup } from "@/lib/mods/hero-mods";
import { nextMatchSkinsSupported } from "@/lib/next-match-skins";
import type { LocalMod } from "@/types/mods";

export const useWearHint = (
  hero: string,
  group: HeroModGroup<LocalMod>,
  picker: SkinPicker | null,
): HintLineProps => {
  const { t } = useTranslation();
  const gameRunning = useGameRunning();
  const ownSkinsWait = useOwnSkinsWaiting(hero);
  const several = group.activeSkins.length > 1;
  const { groups: conflicts } = useProfileConflicts({ enabled: several });
  const overlap = conflicts.some(
    ({ providers }) =>
      group.activeSkins.filter((mod) => providers.includes(mod.remoteId))
        .length > 1,
  );

  if (picker?.pause) {
    return {
      icon: <Info />,
      tone: "warning",
      title: t("skins.hint.nextMatch"),
      detail: t(`squads.settings.hotSwap.status.${picker.pause}`),
    };
  }
  if (ownSkinsWait) {
    return {
      icon: <Info />,
      title: t("skins.hint.ownSkinsWait"),
      detail: t("skins.hint.ownSkinsWaitDetail"),
    };
  }
  if (picker) {
    return {
      icon: <ArrowLeftRight />,
      title: t("skins.hint.nextMatch"),
      detail: t("skins.hint.nextMatchDetail"),
    };
  }
  if (gameRunning) {
    return {
      icon: <Info />,
      tone: "warning",
      title: t("skins.hint.restart"),
      detail: nextMatchSkinsSupported() ? t("skins.hint.restartDetail") : "",
    };
  }
  if (several && overlap) {
    return {
      icon: <Info />,
      title: t("skins.hint.overlap"),
      detail: t("skins.hint.overlapDetail"),
    };
  }
  return {
    icon: <Shirt />,
    title: t("skins.hint.wear"),
    detail: t("skins.hint.wearDetail"),
  };
};
