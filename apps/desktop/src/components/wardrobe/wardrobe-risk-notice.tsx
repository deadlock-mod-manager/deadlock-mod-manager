import { Button } from "@deadlock-mods/ui/components/button";
import { LightningIcon, WarningIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ConfirmSquadActionDialog } from "@/components/squads/confirm-squad-action-dialog";
import { OFFER_ACTION_BUTTON } from "@/components/squads/prompt-button-classes";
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
      className='flex flex-col gap-3 rounded-[12px] border border-[#E3B35A]/40 bg-[#E3B35A]/5 p-[15px]'>
      <div className='flex gap-2.5'>
        <WarningIcon
          aria-hidden
          className='size-[18px] shrink-0 text-[#E3B35A]'
        />
        <div className='flex min-w-0 flex-1 flex-col gap-[3px]'>
          <h3
            className='font-semibold text-sm leading-[18px]'
            id='wardrobe-risk-title'>
            {t("squads.redesign.heroes.wardrobe.risk.title")}
          </h3>
          <p className='text-muted-foreground text-xs leading-[1.45]'>
            {t("squads.redesign.heroes.wardrobe.risk.description")}
          </p>
        </div>
      </div>
      <div className='flex flex-wrap items-center gap-2'>
        <Button
          className={`${OFFER_ACTION_BUTTON} px-[14px]`}
          onClick={() => setDismissed(true)}>
          {t("squads.redesign.heroes.wardrobe.risk.notNow")}
        </Button>
        <Button
          className={`${OFFER_ACTION_BUTTON} px-[13px]`}
          icon={<LightningIcon />}
          onClick={() => setConfirming(true)}
          variant='outline'>
          {t("squads.redesign.heroes.wardrobe.risk.turnOn")}
        </Button>
      </div>
      <ConfirmSquadActionDialog
        actionLabel={t("squads.advanced.hotSwapConfirmAction")}
        description={t("squads.advanced.hotSwapConfirmDescription")}
        onConfirm={() => setHotSwapEnabled(true)}
        onOpenChange={setConfirming}
        open={confirming}
        title={t("squads.advanced.hotSwapConfirmTitle")}
      />
    </section>
  );
};
