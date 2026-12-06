import { Button } from "@deadlock-mods/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@deadlock-mods/ui/components/dropdown-menu";
import {
  DotsThreeIcon,
  LightningIcon,
  ProhibitIcon,
  ShieldIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import {
  ignoreProposal,
  keepOwnSkin,
  type SquadProposal,
} from "@/lib/squads/reception";
import { alwaysWearFriendSkins } from "@/lib/squads/reception-offer-actions";

const ITEM_CLASS =
  "gap-2.5 rounded-[6px] px-2.5 py-[9px] text-[13px] leading-[17px] [&>svg]:size-[15px]";

/** The offer's lasting answers, shared by the toast and the Squads page banner. */
export const SquadOfferMenu = ({ proposal }: { proposal: SquadProposal }) => {
  const { t } = useTranslation();
  const name = proposal.memberName;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label={t("squads.redesign.c.offer.more")}
          className='rounded-[8px] bg-transparent shadow-none'
          size='icon'
          variant='outline'>
          <DotsThreeIcon className='h-4 w-4' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align='start'
        className='w-auto min-w-[300px] rounded-[10px] bg-[#1E1A18] p-[5px] shadow-[0_8px_24px_#00000088]'>
        <DropdownMenuItem
          className={ITEM_CLASS}
          onSelect={() => alwaysWearFriendSkins(proposal)}>
          <LightningIcon className='h-4 w-4' />
          {t("squads.redesign.c.offer.alwaysWear", { name })}
        </DropdownMenuItem>
        <DropdownMenuItem
          className={ITEM_CLASS}
          onSelect={() => keepOwnSkin(proposal.heroKey)}>
          <ShieldIcon className='h-4 w-4' />
          {t("squads.redesign.c.offer.keepOwn", { hero: proposal.heroKey })}
        </DropdownMenuItem>
        <DropdownMenuItem
          className={ITEM_CLASS}
          onSelect={() => ignoreProposal(proposal)}>
          <ProhibitIcon className='h-4 w-4' />
          {t("squads.redesign.c.offer.neverWear")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
