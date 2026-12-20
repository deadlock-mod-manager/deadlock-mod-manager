import { Button } from "@deadlock-mods/ui/components/button";
import { TShirtIcon } from "@phosphor-icons/react";
import { acceptProposal, snoozeProposal } from "@/lib/squads/proposals";
import type { OpenOffer } from "@/lib/squads/use-open-offers";
import { squadButtonVariants } from "./squad-button-variants";
import { SquadOfferMenu } from "./squad-reception-offer-menu";

const LAYOUT = {
  banner: { size: "banner", icon: true },
  toast: { size: "offer", icon: true },
  line: { size: "line", icon: false },
} as const;

type OfferActionsProps = {
  offer: OpenOffer;
  /** The shell the buttons sit in, which sets their size. */
  layout: keyof typeof LAYOUT;
  notNowLabel: string;
  wearLabel: string;
};

/** Not now, Wear it and the lasting answers of one offer. */
export const OfferActions = ({
  offer,
  layout,
  notNowLabel,
  wearLabel,
}: OfferActionsProps) => {
  const { size, icon } = LAYOUT[layout];
  const buttonSize = layout === "line" ? "sm" : undefined;

  return (
    <>
      <Button
        className={squadButtonVariants({ size, variant: "outline" })}
        onClick={() => snoozeProposal(offer)}
        size={buttonSize}
        variant='outline'>
        {notNowLabel}
      </Button>
      <Button
        className={squadButtonVariants({ size, variant: "primary" })}
        icon={icon ? <TShirtIcon /> : undefined}
        onClick={() => acceptProposal(offer)}
        size={buttonSize}>
        {wearLabel}
      </Button>
      <SquadOfferMenu proposal={offer} />
    </>
  );
};
