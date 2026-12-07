import { useTranslation } from "react-i18next";
import type { SquadProposal } from "@/lib/squads/proposals";
import { offerOwnSkin } from "@/lib/squads/use-open-offers";
import { usePersistedStore } from "@/lib/store";
import { OfferActions } from "./offer-actions";
import { offerBody } from "./offer-body";
import { OfferThumb } from "./offer-thumb";

export const SquadOfferToast = ({ proposal }: { proposal: SquadProposal }) => {
  const { t } = useTranslation();
  const localMods = usePersistedStore((state) => state.localMods);
  const offer = { ...proposal, ownSkin: offerOwnSkin(proposal, localMods) };

  return (
    <div className='flex w-full flex-col gap-3 rounded-[12px] border border-primary/25 bg-[#171412] p-[15px] text-foreground shadow-lg'>
      <div className='flex gap-3'>
        <OfferThumb remoteId={offer.remoteId} size='toast' />
        <div className='flex min-w-0 flex-1 flex-col gap-[3px]'>
          <p className='font-semibold text-sm leading-[18px]'>
            {t("squads.offer.title", {
              name: offer.memberName,
              hero: offer.heroKey,
              mod: offer.modName,
            })}
          </p>
          <p className='text-muted-foreground text-xs leading-[1.45]'>
            {offerBody(t, offer, "toast")}
          </p>
        </div>
      </div>
      <div className='flex items-center gap-2'>
        <OfferActions
          layout='toast'
          notNowLabel={t("squads.offer.notNow")}
          offer={offer}
          wearLabel={t("squads.offer.wear")}
        />
      </div>
    </div>
  );
};
