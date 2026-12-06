import { useTranslation } from "react-i18next";
import type { OpenOffer } from "@/lib/squads/use-open-offers";
import { OfferActions } from "./offer-actions";
import { offerBody } from "./offer-body";
import { OfferThumb } from "./offer-thumb";

/** A friend's skin waiting for the user's answer, for a member set to Ask. Not now hides it until the next launch. */
export const SquadsOfferBanner = ({ offer }: { offer: OpenOffer }) => {
  const { t } = useTranslation();

  return (
    <section className='flex flex-wrap items-center gap-x-3.5 gap-y-3 rounded-xl border border-primary/25 bg-primary/[0.06] px-[15px] py-[13px]'>
      <OfferThumb remoteId={offer.remoteId} size='banner' />
      <div className='flex min-w-0 flex-1 basis-64 flex-col gap-[3px]'>
        <h2 className='font-semibold text-sm leading-[18px]'>
          {t("squads.offer.title", {
            name: offer.memberName,
            hero: offer.heroKey,
            mod: offer.modName,
          })}
        </h2>
        <p className='text-muted-foreground text-xs leading-[15px]'>
          {offerBody(t, offer, "banner")}
        </p>
      </div>
      <div className='flex shrink-0 items-center gap-2.5'>
        <OfferActions
          layout='banner'
          notNowLabel={t("squads.offer.notNow")}
          offer={offer}
          wearLabel={t("squads.offer.wear")}
        />
      </div>
    </section>
  );
};
