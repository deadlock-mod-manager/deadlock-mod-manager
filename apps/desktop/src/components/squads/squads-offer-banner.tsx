import { Button } from "@deadlock-mods/ui/components/button";
import { TShirtIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useMod } from "@/hooks/use-mod";
import { acceptProposal, type SquadProposal } from "@/lib/squads/reception";
import { SquadPickThumb } from "./squad-pick-thumb";
import { SquadOfferMenu } from "./squad-reception-offer-menu";
import {
  snoozeOffer,
  useIsOfferSnoozed,
} from "@/lib/squads/reception-offer-actions";

type SquadsOfferBannerProps = {
  proposal: SquadProposal;
  /** The user's own skin on the hero that the friend's would replace, when known. */
  ownSkin: string | null;
};

/** A friend's skin waiting for the user's answer, for a member set to Ask. Not now hides it until the next launch. */
export const SquadsOfferBanner = ({
  proposal,
  ownSkin,
}: SquadsOfferBannerProps) => {
  const { t } = useTranslation();
  const { data: mod } = useMod(proposal.remoteId);
  const snoozed = useIsOfferSnoozed(proposal);
  if (snoozed) return null;
  const params = {
    name: proposal.memberName,
    hero: proposal.heroKey,
    mod: proposal.modName,
    skin: ownSkin,
  };
  const body = !proposal.replacesOwnSkin
    ? t("squads.redesign.b.offer.bodyNew", params)
    : ownSkin
      ? t("squads.redesign.b.offer.bodyReplacesNamed", params)
      : t("squads.redesign.b.offer.bodyReplaces", params);

  return (
    <section className='flex flex-wrap items-center gap-x-3.5 gap-y-3 rounded-xl border border-primary/25 bg-primary/[0.06] px-[15px] py-[13px]'>
      {mod ? (
        <SquadPickThumb className='size-11 rounded-lg' mod={mod} />
      ) : (
        <span
          aria-hidden
          className='flex size-11 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground'>
          <TShirtIcon className='size-5' />
        </span>
      )}
      <div className='flex min-w-0 flex-1 basis-64 flex-col gap-[3px]'>
        <h2 className='font-semibold text-sm leading-[18px]'>
          {t("squads.redesign.b.offer.title", params)}
        </h2>
        <p className='text-muted-foreground text-xs leading-[15px]'>{body}</p>
      </div>
      <div className='flex shrink-0 items-center gap-2.5'>
        <Button
          className='px-3.5 font-semibold text-[13px] shadow-none'
          onClick={() => snoozeOffer(proposal)}
          variant='outline'>
          {t("squads.redesign.b.offer.notNow")}
        </Button>
        <Button
          className='px-3.5 font-semibold shadow-none'
          icon={<TShirtIcon />}
          onClick={() => acceptProposal(proposal)}>
          {t("squads.redesign.b.offer.wear")}
        </Button>
        <SquadOfferMenu proposal={proposal} />
      </div>
    </section>
  );
};
