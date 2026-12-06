import { Button } from "@deadlock-mods/ui/components/button";
import { EyeIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { acceptProposal, type SquadProposal } from "@/lib/squads/reception";
import { MemberReceptionLine } from "./member-reception-line";
import { RECEPTION_LINE_BUTTON } from "./prompt-button-classes";
import {
  snoozeOffer,
  useIsOfferSnoozed,
} from "@/lib/squads/reception-offer-actions";
import { SquadOfferMenu } from "./squad-reception-offer-menu";

/** A friend's skin waiting for your answer; Not now hides it for this session. */
export const MemberReceptionOfferLine = ({
  proposal,
}: {
  proposal: SquadProposal;
}) => {
  const { t } = useTranslation();
  const snoozed = useIsOfferSnoozed(proposal);
  if (snoozed) return null;

  return (
    <MemberReceptionLine
      actions={
        <>
          <Button
            className={RECEPTION_LINE_BUTTON.outline}
            onClick={() => snoozeOffer(proposal)}
            size='sm'
            variant='outline'>
            {t("squads.redesign.f.status.notNow")}
          </Button>
          <Button
            className={RECEPTION_LINE_BUTTON.primary}
            onClick={() => acceptProposal(proposal)}
            size='sm'>
            {t("squads.redesign.f.status.wearIt")}
          </Button>
          <SquadOfferMenu proposal={proposal} />
        </>
      }
      detail={
        proposal.replacesOwnSkin
          ? t("squads.reception.replacesOwnSkin", { hero: proposal.heroKey })
          : undefined
      }
      icon={<EyeIcon />}
      line={t("squads.redesign.f.status.waiting.line", {
        name: proposal.memberName,
        hero: proposal.heroKey,
        mod: proposal.modName,
      })}
      title={t("squads.redesign.f.status.waiting.title")}
      tone='primary'
    />
  );
};
