import type { Squad, SquadMember } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  CrownSimpleIcon,
  InfoIcon,
  LinkIcon,
  UserPlusIcon,
} from "@phosphor-icons/react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { memberLabel } from "@/lib/squads/member-label";
import { useCreateInvite, useKickMember } from "@/lib/squads/use-squads";
import { formatSquadDate } from "./format-squad-date";
import { MemberRowSelf } from "./member-row-self";
import type { MemberRemoval } from "./member-row-types";
import { squadButtonVariants } from "./squad-button-variants";
import { SquadInviteFlow } from "./squad-invite-flow";
import type { SquadInviteStep } from "./squad-invite-step";
import { SquadMemberRow } from "./squad-member-row";
import { SquadMenu } from "./squad-menu";
import { SquadPicks } from "./squad-picks";
import { SquadsCard } from "./squads-card";
import { useSquadsSession } from "./squads-session-context";

const INVITE_EXPIRY_HOURS = 24;

type SquadCardProps = {
  squad: Squad;
  /** Rendered above the squad picks in the right-hand column. */
  aside?: ReactNode;
};

export const SquadCard = ({ squad, aside }: SquadCardProps) => {
  const { t, i18n } = useTranslation();
  const { serverOrigin, steamId } = useSquadsSession();
  const isOwner = squad.ownerSteamId === steamId;
  const canInviteFriends = isOwner && squad.invitations !== undefined;
  const createInvite = useCreateInvite(serverOrigin, squad.id);
  const kick = useKickMember(serverOrigin, squad.id);
  const [inviteStep, setInviteStep] = useState<SquadInviteStep>(null);
  const showPicks = squad.picks !== undefined;

  const removalOf = (member: SquadMember): MemberRemoval | undefined =>
    isOwner
      ? {
          label: t("squads.home.row.removeMember"),
          title: t("squads.confirm.kickTitle"),
          description: t("squads.confirm.kickDescription", {
            member: memberLabel(member),
            name: squad.name,
          }),
          action: t("squads.confirm.kickAction"),
          onConfirm: () => kick.mutate(member.steamId),
        }
      : undefined;

  return (
    <div
      className={
        aside || showPicks
          ? "grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_400px]"
          : "flex flex-col"
      }>
      <div className='flex min-w-0 flex-col gap-3.5'>
        <SquadsCard className='flex flex-wrap items-center gap-x-2.5 gap-y-3 px-4 py-3.5'>
          <div className='min-w-0 flex-1 space-y-[3px]'>
            <div className='flex min-w-0 items-center gap-2'>
              <h3 className='truncate font-bold text-[17px] leading-[22px]'>
                {squad.name}
              </h3>
              {isOwner && (
                <span className='flex shrink-0 items-center gap-[5px] rounded-full bg-primary/[0.078] px-2 py-[3px] font-semibold text-[11px] text-primary leading-[1.21]'>
                  <CrownSimpleIcon className='size-[11px]' />
                  {t("squads.ownServer.header.owner")}
                </span>
              )}
            </div>
            <p className='text-muted-foreground text-xs leading-[15px]'>
              {squad.expiresAt
                ? t("squads.ownServer.header.metaEnds", {
                    count: squad.members.length,
                    date: formatSquadDate(squad.expiresAt, i18n.language),
                  })
                : t("squads.ownServer.header.metaNoExpiry", {
                    count: squad.members.length,
                  })}
            </p>
          </div>
          <div className='flex flex-wrap items-center gap-2.5'>
            {isOwner && (
              <Button
                className={squadButtonVariants({
                  size: "card",
                  variant: "plain",
                })}
                disabled={createInvite.isPending}
                icon={<LinkIcon className='size-4' />}
                onClick={() =>
                  createInvite.mutate(
                    { expiresInHours: INVITE_EXPIRY_HOURS, maxUses: null },
                    {
                      onSuccess: (invite) =>
                        setInviteStep({ kind: "code", invite }),
                    },
                  )
                }
                variant='outline'>
                {t("squads.invite.invite")}
              </Button>
            )}
            {canInviteFriends && (
              <Button
                className={squadButtonVariants({
                  size: "card",
                  variant: "plain",
                })}
                icon={<UserPlusIcon className='size-4' />}
                onClick={() => setInviteStep({ kind: "friends" })}
                variant='outline'>
                {t("squads.inviteFriends.button")}
              </Button>
            )}
            <SquadMenu isOwner={isOwner} squad={squad} />
          </div>
        </SquadsCard>

        <SquadsCard heading={t("squads.ownServer.members.title")}>
          <ul className='divide-y border-t'>
            {squad.members.map((member) =>
              member.steamId === steamId ? (
                <MemberRowSelf key={member.steamId} member={member} />
              ) : (
                <SquadMemberRow
                  isOwner={member.steamId === squad.ownerSteamId}
                  key={member.steamId}
                  member={member}
                  removal={removalOf(member)}
                  squad={squad}
                />
              ),
            )}
          </ul>
        </SquadsCard>
        <p className='flex items-start gap-1.5 text-muted-foreground text-xs'>
          <InfoIcon className='mt-px size-[13px] shrink-0' />
          {t("squads.ownServer.members.legend")}
        </p>
      </div>

      {(aside || showPicks) && (
        <div className='flex min-w-0 flex-col gap-3'>
          {aside}
          {showPicks && <SquadPicks squad={squad} />}
        </div>
      )}

      <SquadInviteFlow
        canInviteFriends={canInviteFriends}
        onStepChange={setInviteStep}
        squad={squad}
        step={inviteStep}
      />
    </div>
  );
};
