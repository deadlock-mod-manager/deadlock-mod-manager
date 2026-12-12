import { Button } from "@deadlock-mods/ui/components/button";
import { LightningIcon, WarningIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SquadConfirmDialog } from "@/components/squads/squad-confirm-dialog";
import { squadButtonVariants } from "@/components/squads/squad-button-variants";
import { usePersistedStore } from "@/lib/store";

/**
 * While the game runs, picks wait for the experimental option. It turns on
 * here, after the same risk confirmation as in Squad settings.
 */
export const WardrobeRiskNotice = () => {
  const { t } = useTranslation();
  const setHotSwapEnabled = usePersistedStore(
    (state) => state.setHotSwapEnabled,
  );
  const [dismissed, setDismissed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  if (dismissed) return null;

  return (
    <section
      aria-labelledby='wardrobe-risk-title'
      className='flex flex-col gap-3 rounded-[12px] border border-[rgb(var(--squad-warning)/0.4)] bg-[rgb(var(--squad-warning)/0.05)] p-[15px]'>
      <div className='flex gap-2.5'>
        <WarningIcon
          aria-hidden
          className='size-[18px] shrink-0 text-[rgb(var(--squad-warning))]'
        />
        <div className='flex min-w-0 flex-1 flex-col gap-[3px]'>
          <h3
            className='font-semibold text-sm leading-[18px]'
            id='wardrobe-risk-title'>
            {t("squads.heroes.wardrobe.risk.title")}
          </h3>
          <p className='text-muted-foreground text-xs leading-[1.45]'>
            {t("squads.heroes.wardrobe.risk.description")}
          </p>
        </div>
      </div>
      <div className='flex flex-wrap items-center gap-2'>
        <Button
          className={squadButtonVariants({ size: "offer", variant: "primary" })}
          onClick={() => setDismissed(true)}>
          {t("squads.heroes.wardrobe.risk.notNow")}
        </Button>
        <Button
          className={squadButtonVariants({ size: "offer", variant: "outline" })}
          icon={<LightningIcon />}
          onClick={() => setConfirming(true)}
          variant='outline'>
          {t("squads.heroes.wardrobe.risk.turnOn")}
        </Button>
      </div>
      <SquadConfirmDialog
        actionLabel={t("squads.advanced.hotSwapConfirmAction")}
        description={t("squads.advanced.hotSwapConfirmDescription")}
        icon={<LightningIcon />}
        onConfirm={() => setHotSwapEnabled(true)}
        onOpenChange={setConfirming}
        open={confirming}
        title={t("squads.advanced.hotSwapConfirmTitle")}
      />
    </section>
  );
};
