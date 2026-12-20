import { Button } from "@deadlock-mods/ui/components/button";
import { Checkbox } from "@deadlock-mods/ui/components/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { Label } from "@deadlock-mods/ui/components/label";
import { DownloadSimpleIcon } from "@phosphor-icons/react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { MissingSkinsGroup } from "@/lib/squads/launch-missing-skins";
import type { MissingSkinsAnswer } from "@/lib/squads/missing-skins-prompt";
import { cn, formatSize } from "@/lib/utils";
import { squadButtonVariants } from "./squad-button-variants";
import { SKIN_DIALOG } from "./squad-dialog-classes";
import { SquadDialogIcon } from "./squad-dialog-icon";
import { SteamFriendAvatar } from "./steam-friend-avatar";

type MissingSkinsDialogProps = {
  groups: readonly MissingSkinsGroup[];
  onAnswer: (answer: MissingSkinsAnswer) => void;
};

/**
 * Asks before a launch whether to wait for friends' skins that would go on but
 * are not downloaded. Closing the dialog cancels the launch.
 */
export const MissingSkinsDialog = ({
  groups,
  onAnswer,
}: MissingSkinsDialogProps) => {
  const { t } = useTranslation();
  const checkboxId = useId();
  const [remember, setRemember] = useState(false);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onAnswer({ choice: "cancel", remember: false });
      }}>
      <DialogContent className={cn(SKIN_DIALOG.content, "max-w-[580px]")}>
        <DialogHeader className={SKIN_DIALOG.header}>
          <div className={SKIN_DIALOG.titleRow}>
            <SquadDialogIcon tone='primary'>
              <DownloadSimpleIcon />
            </SquadDialogIcon>
            <DialogTitle className={SKIN_DIALOG.title}>
              {t("squads.states.missing.title")}
            </DialogTitle>
          </div>
          <DialogDescription className={SKIN_DIALOG.description}>
            {t("squads.states.missing.description")}
          </DialogDescription>
        </DialogHeader>
        <div className={SKIN_DIALOG.body}>
          <ul className='flex max-h-60 flex-col gap-2 overflow-y-auto'>
            {groups.map((group) => (
              <li
                className='flex items-center gap-2.5 rounded-lg bg-background px-2.5 py-2'
                key={group.memberId}>
                <SteamFriendAvatar
                  className='size-[26px] shrink-0'
                  name={group.memberName}
                />
                <div className='flex min-w-0 flex-1 flex-col gap-px'>
                  <span className='truncate font-bold text-xs leading-[1.21]'>
                    {group.memberName}
                  </span>
                  <span className='break-words text-muted-foreground text-xs leading-[1.21]'>
                    {group.modNames.join(", ")}
                  </span>
                </div>
                {group.bytes > 0 && (
                  <span className='shrink-0 whitespace-nowrap font-mono text-[11px] text-muted-foreground tabular-nums'>
                    {formatSize(group.bytes)}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <div className='flex items-center gap-2'>
            <Checkbox
              checked={remember}
              className='size-4 rounded-[4px] border-[1.5px] border-[#6B635C] shadow-none data-[state=checked]:border-primary'
              id={checkboxId}
              onCheckedChange={(checked) => setRemember(checked === true)}
            />
            <Label
              className='font-normal text-muted-foreground text-xs leading-[1.21]'
              htmlFor={checkboxId}>
              {t("squads.states.missing.remember")}
            </Label>
          </div>
        </div>
        <DialogFooter className={cn(SKIN_DIALOG.footer, "sm:justify-between")}>
          <Button
            className={squadButtonVariants({ size: "skin", variant: "ghost" })}
            onClick={() => onAnswer({ choice: "cancel", remember: false })}
            variant='ghost'>
            {t("squads.states.missing.cancel")}
          </Button>
          <div className='flex gap-2'>
            <Button
              className={squadButtonVariants({
                size: "skin",
                variant: "outline",
              })}
              onClick={() => onAnswer({ choice: "skip", remember })}
              variant='outline'>
              {t("squads.states.missing.skip")}
            </Button>
            <Button
              className={squadButtonVariants({
                size: "skin",
                variant: "primary",
              })}
              icon={<DownloadSimpleIcon />}
              onClick={() => onAnswer({ choice: "download", remember })}>
              {t("squads.states.missing.download")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
