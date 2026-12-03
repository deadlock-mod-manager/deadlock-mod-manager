import {
  DMM_FRIENDS_SQUAD_ID,
  type Squad,
  type SquadMember,
} from "@deadlock-mods/shared";
import { Badge } from "@deadlock-mods/ui/components/badge";
import { Button } from "@deadlock-mods/ui/components/button";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { memberLabel } from "@/lib/squads/member-label";
import { memberSkinsView } from "@/lib/squads/member-skins-view";
import { memberStatus, presenceDot } from "@/lib/squads/presence";
import { useKickMember } from "@/lib/squads/use-squads";
import { usePersistedStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { ConfirmSquadActionDialog } from "./confirm-squad-action-dialog";
import { EditMainHeroesDialog } from "./edit-main-heroes-dialog";
import { MemberActivity } from "./member-activity";
import { MemberLoadout } from "./member-loadout";
import { MemberMains } from "./member-mains";
import { MemberReceptionSelect } from "./member-reception-select";
import { MemberReceptionStatus } from "./member-reception-status";
import { OwnSharingOff } from "./own-sharing-off";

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
  const [editHeroesOpen, setEditHeroesOpen] = useState(false);
  const localMains = usePersistedStore((state) => state.mainHeroes);
  const localPriorities = usePersistedStore((state) => state.mainPriorities);
  const shareSkins = usePersistedStore((state) => state.shareSkins);
  const showLocalMains = isSelf && localMains.length > 0;
  const name = memberLabel(member);
  const status = memberStatus(member.lastSeenAt, member.inGame, Date.now());
  const dot = presenceDot(status);
  const skinsView = memberSkinsView({
    isSelf,
    shareSkins,
    sharesSkins: member.sharesSkins,
    hasLoadout: member.loadout !== null,
  });

  return (
    <li className='flex flex-col gap-2 py-3'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='flex min-w-0 items-center gap-2'>
          {dot && (
            <span
              aria-label={t(`squads.member.${dot}`)}
              className={cn(
                "size-2 shrink-0 rounded-full",
                dot === "online" ? "bg-green-500" : "bg-muted-foreground/40",
              )}
              role='img'
              title={t(`squads.member.${dot}`)}
            />
          )}
          <span className='truncate font-bold text-sm' title={member.steamId}>
            {name}
          </span>
          <MemberMains
            mains={showLocalMains ? localMains : member.mains}
            priorities={
              showLocalMains ? localPriorities : member.mainPriorities
            }
          />
          {member.steamId === squad.ownerSteamId &&
            squad.id !== DMM_FRIENDS_SQUAD_ID && (
              <Badge variant='secondary'>{t("squads.member.owner")}</Badge>
            )}
          {member.playingWithMe && (
            <Badge variant='secondary'>{t("friends.playingWithYou")}</Badge>
          )}
          {isSelf && <Badge variant='outline'>{t("squads.member.you")}</Badge>}
          {status === "playing" && (
            <MemberActivity activity={member.activity} />
          )}
        </div>
        <div className='ml-auto flex flex-wrap items-center justify-end gap-2'>
          {!isSelf && (
            <MemberReceptionSelect
              squadId={squad.id}
              steamId={member.steamId}
            />
          )}
          {isSelf && (
            <Button
              onClick={() => setEditHeroesOpen(true)}
              size='sm'
              variant='outline'>
              {t("squads.member.editHeroes")}
            </Button>
          )}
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
      {skinsView === "ownSharingOff" && <OwnSharingOff />}
      {skinsView === "loadout" && member.loadout && (
        <MemberLoadout
          canChangeSkins={isSelf}
          loadout={member.loadout.loadout}
        />
      )}
      {(skinsView === "noLoadout" || skinsView === "notSharing") && (
        <p className='text-muted-foreground text-sm'>
          {t(`squads.member.${skinsView}`)}
        </p>
      )}
      {!isSelf && <MemberReceptionStatus steamId={member.steamId} />}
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
      {isSelf && (
        <EditMainHeroesDialog
          onOpenChange={setEditHeroesOpen}
          open={editHeroesOpen}
          steamId={member.steamId}
        />
      )}
    </li>
  );
};
