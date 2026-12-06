import { Button } from "@deadlock-mods/ui/components/button";
import { TShirtIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useMod } from "@/hooks/use-mod";
import { acceptProposal, type SquadProposal } from "@/lib/squads/reception";
import { usePersistedStore } from "@/lib/store";
import { OFFER_ACTION_BUTTON } from "./prompt-button-classes";
import { activeSkinName } from "./squad-exceptions-entries";
import { SquadPickThumb } from "./squad-pick-thumb";
import { snoozeOffer } from "@/lib/squads/reception-offer-actions";
import { SquadOfferMenu } from "./squad-reception-offer-menu";

export const SquadOfferToast = ({ proposal }: { proposal: SquadProposal }) => {
  const { t } = useTranslation();
  const { mod } = useMod(proposal.remoteId);
  const localMods = usePersistedStore((state) => state.localMods);
  const name = proposal.memberName;
  const hero = proposal.heroKey;

  const ownSkin = proposal.replacesOwnSkin
    ? activeSkinName(localMods, hero, proposal.remoteId)
    : null;
  const body = !proposal.replacesOwnSkin
    ? t("squads.redesign.c.offer.goesOn", { hero, name })
    : ownSkin
      ? t("squads.redesign.c.offer.replaces", { skin: ownSkin, name })
      : t("squads.redesign.c.offer.replacesUnnamed", { hero, name });

  return (
    <div className='flex w-full flex-col gap-3 rounded-[12px] border border-primary/25 bg-[#171412] p-[15px] text-foreground shadow-lg'>
      <div className='flex gap-3'>
        {mod ? (
          <SquadPickThumb className='size-[52px] rounded-[8px]' mod={mod} />
        ) : (
          <div
            aria-hidden
            className='flex size-[52px] shrink-0 items-center justify-center rounded-[8px] bg-muted text-muted-foreground'>
            <TShirtIcon className='h-5 w-5' />
          </div>
        )}
        <div className='flex min-w-0 flex-1 flex-col gap-[3px]'>
          <p className='font-semibold text-sm leading-[18px]'>
            {t("squads.redesign.c.offer.title", {
              name,
              hero,
              mod: proposal.modName,
            })}
          </p>
          <p className='text-muted-foreground text-xs leading-[1.45]'>{body}</p>
        </div>
      </div>
      <div className='flex items-center gap-2'>
        <Button
          className={`${OFFER_ACTION_BUTTON} px-[13px]`}
          onClick={() => snoozeOffer(proposal)}
          variant='outline'>
          {t("squads.redesign.c.offer.notNow")}
        </Button>
        <Button
          className={`${OFFER_ACTION_BUTTON} gap-2 px-[14px]`}
          onClick={() => acceptProposal(proposal)}>
          <TShirtIcon className='h-4 w-4' />
          {t("squads.redesign.c.offer.wearIt")}
        </Button>
        <SquadOfferMenu proposal={proposal} />
      </div>
    </div>
  );
};
