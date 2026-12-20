import { useTranslation } from "react-i18next";
import { ExperimentalBadge } from "@/components/shared/experimental-badge";
import { NextMatchConfirmation } from "@/components/wardrobe/next-match-confirmation";
import { HOT_SWAP_TOGGLE_ID } from "@/lib/squads/hot-swap-toggle";
import { usePersistedStore } from "@/lib/store";
import { NextMatchOptions } from "./next-match-options";
import { SettingToggleRow } from "./setting-row";
import { useNextMatchToggle } from "./use-next-match-toggle";

export const NextMatchSettings = ({
  compact = false,
}: {
  compact?: boolean;
}) => {
  const { t } = useTranslation();
  const toggle = useNextMatchToggle();
  const markFeatureUsed = usePersistedStore((state) => state.markFeatureUsed);

  return (
    <div className='flex flex-col gap-3'>
      <SettingToggleRow
        badge={<ExperimentalBadge />}
        checked={toggle.enabled}
        compact={compact}
        description={
          compact
            ? t(toggle.enabled ? "wardrobe.switch.on" : "wardrobe.switch.off")
            : t(
                toggle.enabled
                  ? "squads.settings.hotSwap.descriptionOn"
                  : "squads.settings.hotSwap.descriptionOff",
              )
        }
        disabled={toggle.removing}
        id={HOT_SWAP_TOGGLE_ID}
        onCheckedChange={(checked) => {
          markFeatureUsed("wardrobe");
          toggle.setChecked(checked);
        }}
        title={t(
          compact ? "wardrobe.switch.title" : "squads.settings.hotSwap.title",
        )}
      />
      <NextMatchOptions compact={compact} />
      <NextMatchConfirmation
        onOpenChange={toggle.setConfirming}
        open={toggle.confirming}
      />
    </div>
  );
};
