import {
  isFriendsSquad,
  type Squad,
  type SquadInvite,
} from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  useCreateInvite,
  useDeleteSquad,
  useLeaveSquad,
} from "@/lib/squads/use-squads";
import { ConfirmSquadActionDialog } from "./confirm-squad-action-dialog";
import { formatSquadDate } from "./format-squad-date";
import { FriendsSquadHeader } from "./friends-squad-header";
import { InviteCodeDialog } from "./invite-code-dialog";
import { InviteSteamFriendsDialog } from "./invite-steam-friends-dialog";
import { SquadSharingSwitch } from "./squad-sharing-switch";
import { SquadMemberRow } from "./squad-member-row";
import { SquadPicks } from "./squad-picks";

const INVITE_EXPIRY_HOURS = 24;

type SquadCardProps = {
  serverOrigin: string;
  squad: Squad;
  steamId: string;
};

export const SquadCard = ({ serverOrigin, squad, steamId }: SquadCardProps) => {
  const { t, i18n } = useTranslation();
  const friendsSquad = isFriendsSquad(squad);
  const isOwner = squad.ownerSteamId === steamId && !friendsSquad;
  const createInvite = useCreateInvite(serverOrigin, squad.id);
  const leave = useLeaveSquad(serverOrigin);
  const remove = useDeleteSquad(serverOrigin);
  const [invite, setInvite] = useState<SquadInvite | null>(null);
  const [confirming, setConfirming] = useState<"leave" | "delete" | null>(null);
  const [invitingFriends, setInvitingFriends] = useState(false);

  return (
    <section className='flex flex-col gap-3 rounded-lg border p-4'>
      {friendsSquad ? (
        <FriendsSquadHeader friendCount={squad.members.length - 1} />
      ) : (
        <div className='flex flex-wrap items-start justify-between gap-2'>
          <div className='min-w-0 space-y-1'>
            <h3 className='truncate font-bold text-sm'>{squad.name}</h3>
            <p className='text-muted-foreground text-xs'>
              {t("squads.squad.members", { count: squad.members.length })}
              {" · "}
              {squad.expiresAt
                ? t("squads.squad.endsOn", {
                    date: formatSquadDate(squad.expiresAt, i18n.language),
                  })
                : t("squads.squad.noExpiry")}
            </p>
          </div>
          <div className='flex flex-wrap gap-2'>
            {isOwner && (
              <Button
                disabled={createInvite.isPending}
                onClick={() =>
                  createInvite.mutate(
                    { expiresInHours: INVITE_EXPIRY_HOURS, maxUses: null },
                    { onSuccess: setInvite },
                  )
                }
                size='sm'>
                {t("squads.invite.invite")}
              </Button>
            )}
            {isOwner && squad.invitations !== undefined && (
              <Button
                onClick={() => setInvitingFriends(true)}
                size='sm'
                variant='outline'>
                {t("squads.inviteFriends.button")}
              </Button>
            )}
            <Button
              disabled={leave.isPending}
              onClick={() => setConfirming("leave")}
              size='sm'
              variant='outline'>
              {t("squads.squad.leave")}
            </Button>
            {isOwner && (
              <Button
                disabled={remove.isPending}
                onClick={() => setConfirming("delete")}
                size='sm'
                variant='destructiveOutline'>
                {t("squads.squad.delete")}
              </Button>
            )}
          </div>
        </div>
      )}

      <SquadSharingSwitch
        serverOrigin={serverOrigin}
        sharesSkins={
          squad.members.find((member) => member.steamId === steamId)
            ?.sharesSkins
        }
        squadId={squad.id}
      />

      <ul className='divide-y border-t'>
        {squad.members.map((member) => (
          <SquadMemberRow
            canKick={isOwner && member.steamId !== steamId}
            isSelf={member.steamId === steamId}
            key={member.steamId}
            member={member}
            serverOrigin={serverOrigin}
            squad={squad}
          />
        ))}
      </ul>

      {!friendsSquad && (
        <SquadPicks
          serverOrigin={serverOrigin}
          squad={squad}
          steamId={steamId}
        />
      )}

      <InviteCodeDialog
        invite={invite}
        onOpenChange={(open) => {
          if (!open) setInvite(null);
        }}
        squadName={squad.name}
      />
      {isOwner && squad.invitations !== undefined && (
        <InviteSteamFriendsDialog
          invitations={squad.invitations}
          onOpenChange={setInvitingFriends}
          open={invitingFriends}
          serverOrigin={serverOrigin}
          squad={squad}
          steamId={steamId}
        />
      )}
      <ConfirmSquadActionDialog
        actionLabel={
          confirming === "delete"
            ? t("squads.confirm.deleteAction")
            : t("squads.confirm.leaveAction")
        }
        description={
          confirming === "delete"
            ? t("squads.confirm.deleteDescription")
            : t("squads.confirm.leaveDescription")
        }
        onConfirm={() =>
          confirming === "delete"
            ? remove.mutate(squad.id)
            : leave.mutate(squad.id)
        }
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
        open={confirming !== null}
        title={t(
          confirming === "delete"
            ? "squads.confirm.deleteTitle"
            : "squads.confirm.leaveTitle",
          { name: squad.name },
        )}
      />
    </section>
  );
};
