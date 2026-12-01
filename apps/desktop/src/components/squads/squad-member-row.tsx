import type { Squad, SquadMember } from "@deadlock-mods/shared";
import { Badge } from "@deadlock-mods/ui/components/badge";
import { Button } from "@deadlock-mods/ui/components/button";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { memberLabel } from "@/lib/squads/member-label";
import { useKickMember } from "@/lib/squads/use-squads";
import { ConfirmSquadActionDialog } from "./confirm-squad-action-dialog";

type SquadMemberRowProps = {
  serverOrigin: string;
  squad: Squad;
  member: SquadMember;
  isSelf: boolean;
  canKick: boolean;
};

export const SquadMemberRow = ({
  serverOrigin,
  squad,
  member,
  isSelf,
  canKick,
}: SquadMemberRowProps) => {
  const { t } = useTranslation();
  const kick = useKickMember(serverOrigin, squad.id);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const name = memberLabel(member);

  return (
    <li className='flex flex-col gap-2 py-3'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='flex min-w-0 items-center gap-2'>
          <span className='truncate font-bold text-sm' title={member.steamId}>
            {name}
          </span>
          {member.steamId === squad.ownerSteamId && (
            <Badge variant='secondary'>{t("squads.member.owner")}</Badge>
          )}
          {isSelf && <Badge variant='outline'>{t("squads.member.you")}</Badge>}
        </div>
        <div className='ml-auto flex flex-wrap items-center justify-end gap-2'>
          {canKick && (
            <Button
              disabled={kick.isPending}
              onClick={() => setConfirmOpen(true)}
              size='sm'
              variant='destructiveOutline'>
              {t("squads.member.kick")}
            </Button>
          )}
        </div>
      </div>
      <ConfirmSquadActionDialog
        actionLabel={t("squads.confirm.kickAction")}
        description={t("squads.confirm.kickDescription", {
          member: name,
          name: squad.name,
        })}
        onConfirm={() => kick.mutate(member.steamId)}
        onOpenChange={setConfirmOpen}
        open={confirmOpen}
        title={t("squads.confirm.kickTitle")}
      />
    </li>
  );
};
