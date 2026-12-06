import type { Squad } from "@deadlock-mods/shared";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { PlusIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { PICK_DIALOG } from "./squad-dialog-classes";
import { SquadDialogIcon } from "./squad-dialog-icon";
import { SquadPickAddForm } from "./squad-pick-add-form";

type SquadPickAddDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serverOrigin: string;
  squad: Squad;
};

export const SquadPickAddDialog = ({
  open,
  onOpenChange,
  serverOrigin,
  squad,
}: SquadPickAddDialogProps) => {
  const { t } = useTranslation();

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className={PICK_DIALOG.content}>
        <DialogHeader className={PICK_DIALOG.header}>
          <div className={PICK_DIALOG.titleRow}>
            <SquadDialogIcon>
              <PlusIcon />
            </SquadDialogIcon>
            <DialogTitle className={PICK_DIALOG.title}>
              {t("squads.redesign.e.picks.suggestMod")}
            </DialogTitle>
          </div>
          <DialogDescription className='sr-only'>
            {t("squads.redesign.e.picks.subtitle")}
          </DialogDescription>
        </DialogHeader>
        <SquadPickAddForm
          onAdded={() => onOpenChange(false)}
          onCancel={() => onOpenChange(false)}
          serverOrigin={serverOrigin}
          squad={squad}
        />
      </DialogContent>
    </Dialog>
  );
};
