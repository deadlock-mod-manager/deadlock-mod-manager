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
import { Download, Play } from "@deadlock-mods/ui/icons";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { MissingSkinsGroup } from "@/lib/squads/launch-missing-skins";
import type { MissingSkinsAnswer } from "@/lib/squads/missing-skins-prompt";
import { formatSize } from "@/lib/utils";

type MissingSkinsDialogProps = {
  groups: readonly MissingSkinsGroup[];
  onAnswer: (answer: MissingSkinsAnswer) => void;
};

/** Asks before a launch whether to wait for friends' skins that would go on but are not downloaded. */
export const MissingSkinsDialog = ({
  groups,
  onAnswer,
}: MissingSkinsDialogProps) => {
  const { t } = useTranslation();
  const checkboxId = useId();
  const [remember, setRemember] = useState(false);
  const cancel = () => onAnswer({ choice: "cancel", remember: false });

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) cancel();
      }}>
      <DialogContent className='max-w-md'>
        <DialogHeader>
          <DialogTitle>{t("squads.launchMissing.title")}</DialogTitle>
          <DialogDescription>
            {t("squads.launchMissing.description")}
          </DialogDescription>
        </DialogHeader>
        <ul className='flex max-h-60 flex-col gap-1.5 overflow-y-auto text-sm'>
          {groups.map((group) => (
            <li key={group.memberId}>
              {t("squads.launchMissing.line", {
                name: group.memberName,
                mods: group.modNames.join(", "),
              })}
              {group.bytes > 0 && (
                <span className='whitespace-nowrap text-muted-foreground tabular-nums'>
                  {" "}
                  {t("squads.launchMissing.size", {
                    size: formatSize(group.bytes),
                  })}
                </span>
              )}
            </li>
          ))}
        </ul>
        <div className='flex items-center gap-2'>
          <Checkbox
            id={checkboxId}
            checked={remember}
            onCheckedChange={(checked) => setRemember(checked === true)}
          />
          <Label htmlFor={checkboxId} className='font-normal text-sm'>
            {t("squads.launchMissing.dontAskAgain")}
          </Label>
        </div>
        <DialogFooter className='flex-col gap-2 sm:flex-col sm:space-x-0'>
          <Button variant='ghost' onClick={cancel}>
            {t("squads.launchMissing.cancel")}
          </Button>
          <Button
            variant='outline'
            icon={<Play className='h-4 w-4' />}
            onClick={() => onAnswer({ choice: "skip", remember })}>
            {t("squads.launchMissing.skip")}
          </Button>
          <Button
            icon={<Download className='h-4 w-4' />}
            onClick={() => onAnswer({ choice: "download", remember })}>
            {t("squads.launchMissing.download")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
