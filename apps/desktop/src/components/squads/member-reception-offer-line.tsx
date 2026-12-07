import { EyeIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import type { OpenOffer } from "@/lib/squads/use-open-offers";
import { MemberReceptionLine } from "./member-reception-line";
import { OfferActions } from "./offer-actions";

/** A friend's skin waiting for your answer; Not now hides it for this session. */
export const MemberReceptionOfferLine = ({ offer }: { offer: OpenOffer }) => {
  const { t } = useTranslation();

  return (
    <MemberReceptionLine
      actions={
        <OfferActions
          layout='line'
          notNowLabel={t("squads.states.status.notNow")}
          offer={offer}
          wearLabel={t("squads.states.status.wearIt")}
        />
      }
      detail={
        offer.replacesOwnSkin
          ? t("squads.reception.replacesOwnSkin", { hero: offer.heroKey })
          : undefined
      }
      icon={<EyeIcon />}
      line={t("squads.states.status.waiting.line", {
        name: offer.memberName,
        hero: offer.heroKey,
        mod: offer.modName,
      })}
      title={t("squads.states.status.waiting.title")}
      tone='primary'
    />
  );
};
