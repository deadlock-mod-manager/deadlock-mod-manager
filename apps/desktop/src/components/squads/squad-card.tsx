import type { Squad, SquadInvite } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  CrownSimpleIcon,
  InfoIcon,
  LinkIcon,
  UserPlusIcon,
} from "@phosphor-icons/react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCreateInvite } from "@/lib/squads/use-squads";
import { formatSquadDate } from "./format-squad-date";
import { InviteCodeDialog } from "./invite-code-dialog";
import { InviteSteamFriendsDialog } from "./invite-steam-friends-dialog";
import { SQUAD_BUTTON } from "./prompt-button-classes";
import { SquadMemberRow } from "./squad-member-row";
import { SquadMenu } from "./squad-menu";
import { SquadPicks } from "./squad-picks";

const INVITE_EXPIRY_HOURS = 24;

type SquadCardProps = {
  serverOrigin: string;
  squad: Squad;
  steamId: string;
  /** Rendered above the squad picks in the right-hand column. */
  aside?: ReactNode;
};

export const SquadCard = ({
  serverOrigin,
  squad,
  steamId,
  aside,
}: SquadCardProps) => {
  const { t, i18n } = useTranslation();
  const isOwner = squad.ownerSteamId === steamId;
  const canInviteFriends = isOwner && squad.invitations !== undefined;
  const createInvite = useCreateInvite(serverOrigin, squad.id);
  const [invite, setInvite] = useState<SquadInvite | null>(null);
  const [invitingFriends, setInvitingFriends] = useState(false);
  const showPicks = squad.picks !== undefined;

  return (
    <div
      className={
        aside || showPicks
          ? "grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_400px]"
          : "flex flex-col"
      }>
      <div className='flex min-w-0 flex-col gap-3.5'>
        <section className='flex flex-wrap items-center gap-x-2.5 gap-y-3 rounded-xl border border-white/[0.06] bg-card px-4 py-3.5'>
          <div className='min-w-0 flex-1 space-y-[3px]'>
            <div className='flex min-w-0 items-center gap-2'>
              <h3 className='truncate font-bold text-[17px] leading-[22px]'>
                {squad.name}
              </h3>
              {isOwner && (
                <span className='flex shrink-0 items-center gap-[5px] rounded-full bg-primary/[0.078] px-2 py-[3px] font-semibold text-[11px] text-primary leading-[1.21]'>
                  <CrownSimpleIcon className='size-[11px]' />
                  {t("squads.redesign.e.header.owner")}
                </span>
              )}
            </div>
            <p className='text-muted-foreground text-xs leading-[15px]'>
              {squad.expiresAt
                ? t("squads.redesign.e.header.metaEnds", {
                    count: squad.members.length,
                    date: formatSquadDate(squad.expiresAt, i18n.language),
                  })
                : t("squads.redesign.e.header.metaNoExpiry", {
                    count: squad.members.length,
                  })}
            </p>
          </div>
          <div className='flex flex-wrap items-center gap-2.5'>
            {isOwner && (
              <Button
                className={SQUAD_BUTTON}
                disabled={createInvite.isPending}
                icon={<LinkIcon className='size-4' />}
                onClick={() =>
                  createInvite.mutate(
                    { expiresInHours: INVITE_EXPIRY_HOURS, maxUses: null },
                    { onSuccess: setInvite },
                  )
                }
                variant='outline'>
                {t("squads.invite.invite")}
              </Button>
            )}
            {canInviteFriends && (
              <Button
                className={SQUAD_BUTTON}
                icon={<UserPlusIcon className='size-4' />}
                onClick={() => setInvitingFriends(true)}
                variant='outline'>
                {t("squads.inviteFriends.button")}
              </Button>
            )}
            <SquadMenu
              isOwner={isOwner}
              serverOrigin={serverOrigin}
              squad={squad}
              steamId={steamId}
            />
          </div>
        </section>

        <section className='rounded-xl border border-white/[0.06] bg-card'>
          <h4 className='px-4 pt-3 pb-[11px] font-bold text-[11px] text-muted-foreground uppercase leading-[14px] tracking-[1px]'>
            {t("squads.redesign.e.members.title")}
          </h4>
          <ul className='divide-y border-t'>
            {squad.members.map((member) => (
              <SquadMemberRow
                canKick={isOwner && member.steamId !== steamId}
                isSelf={member.steamId === steamId}
                key={member.steamId}
                member={member}
                ownSteamId={steamId}
                serverOrigin={serverOrigin}
                squad={squad}
              />
            ))}
          </ul>
        </section>
        <p className='flex items-start gap-1.5 text-muted-foreground text-xs'>
          <InfoIcon className='mt-px size-[13px] shrink-0' />
          {t("squads.redesign.e.members.legend")}
        </p>
      </div>

      {(aside || showPicks) && (
        <div className='flex min-w-0 flex-col gap-3'>
          {aside}
          {showPicks && (
            <SquadPicks
              serverOrigin={serverOrigin}
              squad={squad}
              steamId={steamId}
            />
          )}
        </div>
      )}

      <InviteCodeDialog
        invite={invite}
        onInviteSteamFriends={
          canInviteFriends
            ? () => {
                setInvite(null);
                setInvitingFriends(true);
              }
            : undefined
        }
        onOpenChange={(open) => {
          if (!open) setInvite(null);
        }}
        squadName={squad.name}
      />
      {canInviteFriends && squad.invitations !== undefined && (
        <InviteSteamFriendsDialog
          invitations={squad.invitations}
          onOpenChange={setInvitingFriends}
          open={invitingFriends}
          serverOrigin={serverOrigin}
          squad={squad}
          steamId={steamId}
        />
      )}
    </div>
  );
};
