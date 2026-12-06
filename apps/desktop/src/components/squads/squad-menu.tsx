import type { Squad } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@deadlock-mods/ui/components/dropdown-menu";
import {
  DotsThreeIcon,
  EyeIcon,
  EyeSlashIcon,
  SignOutIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  useDeleteSquad,
  useLeaveSquad,
  useSetSquadSharing,
} from "@/lib/squads/use-squads";
import { usePersistedStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { SquadConfirmDialog } from "./squad-confirm-dialog";

const ITEM_CLASS =
  "gap-2.5 rounded-[6px] px-2.5 py-2 text-[13px] leading-[1.21] [&>svg]:size-[15px]";

type SquadMenuProps = {
  serverOrigin: string;
  squad: Squad;
  steamId: string;
  isOwner: boolean;
};

export const SquadMenu = ({
  serverOrigin,
  squad,
  steamId,
  isOwner,
}: SquadMenuProps) => {
  const { t } = useTranslation();
  const setSharing = useSetSquadSharing(serverOrigin);
  const leave = useLeaveSquad(serverOrigin);
  const remove = useDeleteSquad(serverOrigin);
  const shareSkins = usePersistedStore((state) => state.shareSkins);
  const [confirming, setConfirming] = useState<"leave" | "delete" | null>(null);

  const sharesSkins = squad.members.find(
    (member) => member.steamId === steamId,
  )?.sharesSkins;
  const pending =
    setSharing.isPending && setSharing.variables.squadId === squad.id;
  const sharesHere = pending
    ? setSharing.variables.sharesSkins
    : (sharesSkins ?? false);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            aria-label={t("squads.redesign.e.menu.label", { name: squad.name })}
            className='size-[34px] rounded-[8px]'
            size='icon'
            variant='outline'>
            <DotsThreeIcon className='size-4' weight='bold' />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align='end'
          className='w-[260px] rounded-[10px] bg-[#1E1A18] p-[5px] shadow-[0_8px_24px_#00000088]'>
          <DropdownMenuItem
            className={ITEM_CLASS}
            disabled={!shareSkins || sharesSkins === undefined || pending}
            onSelect={() =>
              setSharing.mutate({
                squadId: squad.id,
                sharesSkins: !sharesHere,
              })
            }>
            {sharesHere ? <EyeSlashIcon /> : <EyeIcon />}
            <span className='flex flex-col gap-px'>
              <span>
                {t(
                  sharesHere
                    ? "squads.redesign.e.menu.stopSharing"
                    : "squads.redesign.e.menu.shareHere",
                )}
              </span>
              <span className='text-[#A39C90] text-[11px]'>
                {t(
                  !shareSkins
                    ? "squads.redesign.e.menu.masterOffHint"
                    : sharesHere
                      ? "squads.redesign.e.menu.stopSharingHint"
                      : "squads.redesign.e.menu.shareHereHint",
                )}
              </span>
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem
            className={ITEM_CLASS}
            disabled={leave.isPending}
            onSelect={() => setConfirming("leave")}>
            <SignOutIcon />
            {t("squads.confirm.leaveAction")}
          </DropdownMenuItem>
          {isOwner && (
            <DropdownMenuItem
              className={cn(ITEM_CLASS, "text-red-400 focus:text-red-400")}
              disabled={remove.isPending}
              onSelect={() => setConfirming("delete")}>
              <TrashIcon />
              {t("squads.squad.delete")}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <SquadConfirmDialog
        actionLabel={t("squads.confirm.leaveAction")}
        description={t("squads.confirm.leaveDescription")}
        icon={<SignOutIcon />}
        onConfirm={() => leave.mutate(squad.id)}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
        open={confirming === "leave"}
        title={t("squads.confirm.leaveTitle", { name: squad.name })}
      />
      <SquadConfirmDialog
        actionLabel={t("squads.confirm.deleteAction")}
        description={t("squads.confirm.deleteDescription")}
        icon={<TrashIcon />}
        onConfirm={() => remove.mutate(squad.id)}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
        open={confirming === "delete"}
        title={t("squads.confirm.deleteTitle", { name: squad.name })}
        tone='danger'
      />
    </>
  );
};
