import { useTranslation } from "react-i18next";
import { ExperimentalBadge } from "@/components/shared/experimental-badge";
import { NextMatchConfirmation } from "@/components/wardrobe/next-match-confirmation";
import { HOT_SWAP_TOGGLE_ID } from "@/lib/squads/hot-swap-toggle";
import { NextMatchOptions } from "./next-match-options";
import { SettingToggleRow } from "./setting-row";
import { useNextMatchToggle } from "./use-next-match-toggle";

export const NextMatchSettings = () => {
  const { t } = useTranslation();
  const toggle = useNextMatchToggle();

  return (
    <div className='flex flex-col gap-3'>
      <SettingToggleRow
        badge={<ExperimentalBadge />}
        checked={toggle.enabled}
        description={t(
          toggle.enabled
            ? "squads.settings.hotSwap.descriptionOn"
            : "squads.settings.hotSwap.descriptionOff",
        )}
        disabled={toggle.removing}
        id={HOT_SWAP_TOGGLE_ID}
        onCheckedChange={toggle.setChecked}
        title={t("squads.settings.hotSwap.title")}
      />
      <NextMatchOptions />
      <NextMatchConfirmation
        onOpenChange={toggle.setConfirming}
        open={toggle.confirming}
      />
    </div>
  );
};
