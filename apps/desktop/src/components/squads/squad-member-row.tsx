import {
  isFriendsSquad,
  type Squad,
  type SquadMember,
} from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  CaretDownIcon,
  CaretUpIcon,
  UserMinusIcon,
} from "@phosphor-icons/react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { memberLabel } from "@/lib/squads/member-label";
import { useRemoveFriend } from "@/lib/squads/use-friends";
import { useKickMember } from "@/lib/squads/use-squads";
import { MemberLoadout } from "./member-loadout";
import { MemberMains } from "./member-mains";
import { MemberReceptionSelect } from "./member-reception-select";
import { MemberReceptionStatus } from "./member-reception-status";
import { MemberRowFriendAvatar } from "./member-row-friend-avatar";
import { MemberRowMenu } from "./member-row-menu";
import { MemberRowPill } from "./member-row-pill";
import { MemberRowPresence } from "./member-row-presence";
import { MemberRowSelf } from "./member-row-self";
import { MemberRowSetting } from "./member-row-setting";
import { SquadConfirmDialog } from "./squad-confirm-dialog";
import { SquadsEmptyMemberState } from "./squads-empty-member-state";

type SquadMemberRowProps = {
  serverOrigin: string;
  squad: Squad;
  member: SquadMember;
  /** The signed-in user's SteamID64. */
  ownSteamId: string;
  isSelf: boolean;
  canKick: boolean;
};

export const SquadMemberRow = ({
  serverOrigin,
  squad,
  member,
  ownSteamId,
  isSelf,
  canKick,
}: SquadMemberRowProps) => {
  const { t } = useTranslation();
  const kick = useKickMember(serverOrigin, squad.id);
  const unfriend = useRemoveFriend();
  const detailsId = useId();
  const [expanded, setExpanded] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const friendsSquad = isFriendsSquad(squad);
  const isOwner = member.steamId === squad.ownerSteamId && !friendsSquad;

  if (isSelf) return <MemberRowSelf member={member} />;

  const name = memberLabel(member);
  const toggleLabel = t(
    expanded
      ? "squads.redesign.b.row.hideDetails"
      : "squads.redesign.b.row.showDetails",
  );
  const removal = friendsSquad
    ? {
        label: t("friends.remove", { name }),
        title: t("friends.removeConfirm.title", { name }),
        description: t("friends.removeConfirm.description"),
        action: t("friends.removeConfirm.action"),
        confirm: () => unfriend.mutate(member.steamId),
      }
    : canKick
      ? {
          label: t("squads.redesign.b.row.removeMember"),
          title: t("squads.confirm.kickTitle"),
          description: t("squads.confirm.kickDescription", {
            member: name,
            name: squad.name,
          }),
          action: t("squads.confirm.kickAction"),
          confirm: () => kick.mutate(member.steamId),
        }
      : null;

  return (
    <li className='flex flex-col'>
      <div className='flex items-center gap-x-3.5 px-4 py-3.5'>
        <MemberRowFriendAvatar
          name={name}
          ownSteamId={ownSteamId}
          steamId={member.steamId}
        />
        <div className='flex w-[220px] min-w-0 flex-col gap-[3px]'>
          <div className='flex min-w-0 items-center gap-2'>
            <span
              className='truncate font-semibold text-sm leading-[18px]'
              title={member.steamId}>
              {name}
            </span>
            {isOwner && (
              <MemberRowPill>{t("squads.member.owner")}</MemberRowPill>
            )}
            <Button
              aria-controls={detailsId}
              aria-expanded={expanded}
              aria-label={toggleLabel}
              className='size-[18px] shrink-0 text-foreground/80 [&_svg]:size-3.5'
              onClick={() => setExpanded(!expanded)}
              size='icon'
              title={toggleLabel}
              variant='ghost'>
              {expanded ? <CaretUpIcon /> : <CaretDownIcon />}
            </Button>
          </div>
          <MemberRowPresence member={member} />
        </div>
        <div className='flex min-w-0 flex-1 flex-col overflow-hidden'>
          {!member.sharesSkins ? (
            <SquadsEmptyMemberState reason='notSharing' />
          ) : member.loadout ? (
            <MemberLoadout
              loadout={member.loadout.loadout}
              memberId={member.steamId}
            />
          ) : (
            <SquadsEmptyMemberState reason='noLoadout' />
          )}
        </div>
        <div className='flex w-[150px] shrink-0 justify-center'>
          <MemberReceptionSelect
            memberName={name}
            squadId={squad.id}
            steamId={member.steamId}
          />
        </div>
        <MemberRowMenu
          expanded={expanded}
          memberName={name}
          onRemove={removal ? () => setConfirmOpen(true) : undefined}
          onToggleExpanded={() => setExpanded(!expanded)}
          removeLabel={removal?.label}
        />
      </div>
      {expanded && (
        <div
          className='flex flex-col gap-3 pr-4 pb-3.5 pl-[66px]'
          id={detailsId}>
          <div className='flex flex-wrap gap-x-7 gap-y-3'>
            <div className='flex flex-col gap-1.5'>
              <p className='font-bold text-[10px] text-muted-foreground uppercase leading-[13px] tracking-wide'>
                {t("squads.redesign.b.row.mainsOf", { name })}
              </p>
              <MemberMains
                mains={member.mains}
                priorities={member.mainPriorities}
              />
            </div>
            <MemberRowSetting
              memberName={name}
              squadId={squad.id}
              steamId={member.steamId}
            />
          </div>
          <MemberReceptionStatus
            loadout={member.loadout?.loadout}
            memberName={name}
            steamId={member.steamId}
          />
        </div>
      )}
      {removal && (
        <SquadConfirmDialog
          actionLabel={removal.action}
          description={removal.description}
          icon={<UserMinusIcon />}
          onConfirm={removal.confirm}
          onOpenChange={setConfirmOpen}
          open={confirmOpen}
          title={removal.title}
          tone='danger'
        />
      )}
    </li>
  );
};
