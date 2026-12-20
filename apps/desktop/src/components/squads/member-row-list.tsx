import type { Squad, SquadMember } from "@deadlock-mods/shared";
import { InfoIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { memberLabel } from "@/lib/squads/member-label";
import { useRemoveFriend } from "@/lib/squads/use-friends";
import type { MemberRemoval } from "./member-row-types";
import { SquadMemberRow } from "./squad-member-row";
import { SquadsCard } from "./squads-card";
import { useSquadsSession } from "./squads-session-context";

type MemberRowListProps = {
  /** The DMM backend's friends squad; the user's own row is left to the You card. */
  squad: Squad;
};

export const MemberRowList = ({ squad }: MemberRowListProps) => {
  const { t } = useTranslation();
  const { steamId } = useSquadsSession();
  const unfriend = useRemoveFriend();
  const friends = squad.members.filter((member) => member.steamId !== steamId);

  const removalOf = (member: SquadMember): MemberRemoval | undefined => {
    const { userId } = member;
    if (userId === undefined) return undefined;
    const name = memberLabel(member);
    return {
      label: t("friends.remove", { name }),
      title: t("friends.removeConfirm.title", { name }),
      description: t("friends.removeConfirm.description"),
      action: t("friends.removeConfirm.action"),
      onConfirm: () => unfriend.mutate({ userId, name }),
    };
  };

  return (
    <SquadsCard border='foreground' className='flex flex-col'>
      <header className='flex items-center gap-2 border-b px-4 py-3.5 font-bold text-[11px] text-muted-foreground leading-[14px]'>
        <h2 className='uppercase tracking-[1px]'>
          {t("squads.home.list.yourSquad")}
        </h2>
        <span className='font-mono'>
          {t("squads.dmm.friendsCount", { count: friends.length })}
        </span>
      </header>
      <ul className='divide-y'>
        {friends.map((member) => (
          <SquadMemberRow
            isOwner={false}
            key={member.steamId}
            member={member}
            removal={removalOf(member)}
            squad={squad}
          />
        ))}
      </ul>
      <p className='flex items-center gap-1.5 border-t px-4 py-3 text-muted-foreground text-xs leading-[15px]'>
        <InfoIcon aria-hidden className='size-3.5 shrink-0' />
        {t("squads.home.list.legend")}
      </p>
    </SquadsCard>
  );
};
