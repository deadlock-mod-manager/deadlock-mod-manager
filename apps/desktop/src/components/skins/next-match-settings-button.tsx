import { Button } from "@deadlock-mods/ui/components/button";
import { GearSixIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { HintAnchor } from "@/components/feature-hints/hint-anchor";
import { nextMatchSkinsSupported } from "@/lib/next-match-skins";
import { HOT_SWAP_SETTINGS } from "@/lib/squads/hot-swap-toggle";
import { usePersistedStore } from "@/lib/store";

export const NextMatchSettingsButton = ({
  hasSkins,
}: {
  hasSkins: boolean;
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const enabled = usePersistedStore((state) => state.hotSwapEnabled);
  if (!nextMatchSkinsSupported()) return null;

  const open = () => {
    usePersistedStore.getState().markFeatureUsed("wardrobe");
    navigate(HOT_SWAP_SETTINGS);
  };

  return (
    <HintAnchor
      eligible={hasSkins && !enabled}
      hintId='wardrobe'
      onShowMe={open}>
      <Button icon={<GearSixIcon />} onClick={open} size='sm' variant='outline'>
        {t("wardrobe.settings")}
      </Button>
    </HintAnchor>
  );
};
