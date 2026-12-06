import type { Squad } from "@deadlock-mods/shared";
import { InfoIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { SquadMemberRow } from "./squad-member-row";

type MemberRowListProps = {
  serverOrigin: string;
  /** The DMM backend's friends squad; the user's own row is left to the You card. */
  squad: Squad;
  steamId: string;
};

export const MemberRowList = ({
  serverOrigin,
  squad,
  steamId,
}: MemberRowListProps) => {
  const { t } = useTranslation();
  const friends = squad.members.filter((member) => member.steamId !== steamId);

  return (
    <section className='flex flex-col rounded-xl border border-foreground/5 bg-card'>
      <header className='flex items-center gap-2 border-b px-4 py-3.5 font-bold text-[11px] text-muted-foreground leading-[14px]'>
        <h2 className='uppercase tracking-[1px]'>
          {t("squads.redesign.b.list.yourSquad")}
        </h2>
        <span className='font-mono'>
          {t("squads.dmm.friendsCount", { count: friends.length })}
        </span>
      </header>
      <ul className='divide-y'>
        {friends.map((member) => (
          <SquadMemberRow
            canKick={false}
            isSelf={false}
            key={member.steamId}
            member={member}
            ownSteamId={steamId}
            serverOrigin={serverOrigin}
            squad={squad}
          />
        ))}
      </ul>
      <p className='flex items-center gap-1.5 border-t px-4 py-3 text-muted-foreground text-xs leading-[15px]'>
        <InfoIcon aria-hidden className='size-3.5 shrink-0' />
        {t("squads.redesign.b.list.legend")}
      </p>
    </section>
  );
};
