import type { Squad, SquadMember } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  CaretDownIcon,
  CaretUpIcon,
  UserMinusIcon,
} from "@phosphor-icons/react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { friendModsPath } from "@/lib/squads/friend-mods-path";
import { memberLabel } from "@/lib/squads/member-label";
import { useSharedModsOf } from "@/lib/squads/use-friend-mods";
import { MemberLoadout } from "./member-loadout";
import { MemberMains } from "./member-mains";
import { MemberReceptionSelect } from "./member-reception-select";
import { MemberReceptionStatus } from "./member-reception-status";
import { MemberRowFriendAvatar } from "./member-row-friend-avatar";
import { MemberRowMenu } from "./member-row-menu";
import { MemberRowPill } from "./member-row-pill";
import { MemberRowPresence } from "./member-row-presence";
import { MemberRowSetting } from "./member-row-setting";
import type { MemberRemoval } from "./member-row-types";
import { SquadConfirmDialog } from "./squad-confirm-dialog";
import { SquadsEmptyMemberState } from "./squads-empty-member-state";

type SquadMemberRowProps = {
  squad: Squad;
  member: SquadMember;
  isOwner: boolean;
  /** Absent when the user cannot remove this member. */
  removal?: MemberRemoval;
};

/** Another member's row; the user's own is `MemberRowSelf`. */
export const SquadMemberRow = ({
  squad,
  member,
  isOwner,
  removal,
}: SquadMemberRowProps) => {
  const { t } = useTranslation();
  const detailsId = useId();
  const [expanded, setExpanded] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const name = memberLabel(member);
  const sharedMods = useSharedModsOf(member.userId);
  const toggleLabel = t(
    expanded ? "squads.home.row.hideDetails" : "squads.home.row.showDetails",
  );

  return (
    <li className='flex flex-col'>
      <div className='flex items-center gap-x-3.5 px-4 py-3.5'>
        <MemberRowFriendAvatar name={name} steamId={member.steamId} />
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
          modsPath={sharedMods && friendModsPath(sharedMods.userId)}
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
                {t("squads.home.row.mainsOf", { name })}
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
          onConfirm={removal.onConfirm}
          onOpenChange={setConfirmOpen}
          open={confirmOpen}
          title={removal.title}
          tone='danger'
        />
      )}
    </li>
  );
};
