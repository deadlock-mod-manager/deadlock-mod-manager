import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@deadlock-mods/ui/components/popover";
import { SwapIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { HintAnchor } from "@/components/feature-hints/hint-anchor";
import {
  NextMatchOptions,
  useRankedHudWarning,
} from "@/components/settings/next-match-options";
import { hasStatusWhileOff } from "@/components/settings/next-match-status";
import { useNextMatchToggle } from "@/components/settings/use-next-match-toggle";
import { ExperimentalBadge } from "@/components/shared/experimental-badge";
import {
  HeaderToggle,
  HeaderToggleMenuTrigger,
} from "@/components/skins/header-toggle";
import { NextMatchConfirmation } from "@/components/wardrobe/next-match-confirmation";
import { nextMatchSkinsSupported } from "@/lib/next-match-skins";
import { useHotSwapStatus } from "@/lib/squads/hot-swap";
import { HOT_SWAP_TOGGLE_ID } from "@/lib/squads/hot-swap-toggle";
import { usePersistedStore } from "@/lib/store";

export const NextMatchSwitch = ({ hasSkins }: { hasSkins: boolean }) => {
  const { t } = useTranslation();
  const toggle = useNextMatchToggle();
  const statusWhileOff = useHotSwapStatus((state) =>
    hasStatusWhileOff(state.status),
  );
  const rankedWarning = useRankedHudWarning();
  if (!nextMatchSkinsSupported()) return null;

  const label = t("wardrobe.settings");

  return (
    <>
      <HintAnchor
        eligible={hasSkins && !toggle.enabled}
        hintId='wardrobe'
        onShowMe={(anchor) =>
          anchor.querySelector<HTMLElement>(`#${HOT_SWAP_TOGGLE_ID}`)?.focus()
        }>
        <div>
          <HeaderToggle
            badge={<ExperimentalBadge />}
            checked={toggle.enabled}
            description={t(
              toggle.enabled ? "wardrobe.switch.on" : "wardrobe.switch.off",
            )}
            disabled={toggle.removing}
            icon={<SwapIcon weight='duotone' />}
            id={HOT_SWAP_TOGGLE_ID}
            onCheckedChange={(checked) => {
              usePersistedStore.getState().markFeatureUsed("wardrobe");
              toggle.setChecked(checked);
            }}
            title={t("wardrobe.switch.title")}>
            {(toggle.enabled || statusWhileOff || rankedWarning) && (
              <Popover>
                <HeaderToggleMenuTrigger
                  label={label}
                  trigger={PopoverTrigger}
                />
                <PopoverContent
                  align='end'
                  aria-label={label}
                  className='flex max-h-[var(--radix-popover-content-available-height)] w-[400px] max-w-[calc(100vw-2rem)] flex-col gap-3 overflow-y-auto rounded-xl p-5 shadow-lg'
                  collisionPadding={16}
                  sideOffset={8}>
                  <NextMatchOptions compact />
                </PopoverContent>
              </Popover>
            )}
          </HeaderToggle>
        </div>
      </HintAnchor>
      <NextMatchConfirmation
        onOpenChange={toggle.setConfirming}
        open={toggle.confirming}
      />
    </>
  );
};
