import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { UsersThreeIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import type { SuggestableMod } from "@/lib/squads/suggest-targets";
import { useSuggestTargets } from "@/lib/squads/use-suggest-targets";
import { PICK_DIALOG } from "./squad-dialog-classes";
import { SquadDialogIcon } from "./squad-dialog-icon";
import { SuggestToSquadForm } from "./suggest-to-squad-form";

type SuggestToSquadDialogProps = {
  mod: SuggestableMod & { name: string };
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export const SuggestToSquadDialog = ({
  mod,
  open,
  onOpenChange,
}: SuggestToSquadDialogProps) => {
  const { t } = useTranslation();
  const context = useSuggestTargets(mod);

  return (
    <Dialog onOpenChange={onOpenChange} open={open && context !== null}>
      <DialogContent className={PICK_DIALOG.content}>
        <DialogHeader className={PICK_DIALOG.header}>
          <div className={PICK_DIALOG.titleRow}>
            <SquadDialogIcon>
              <UsersThreeIcon />
            </SquadDialogIcon>
            <DialogTitle className={PICK_DIALOG.title}>
              {t("squads.suggest.action")}
            </DialogTitle>
          </div>
          <DialogDescription className={PICK_DIALOG.description}>
            {t("squads.suggest.description", { name: mod.name })}
          </DialogDescription>
        </DialogHeader>
        {context && (
          <SuggestToSquadForm
            onDone={() => onOpenChange(false)}
            remoteId={mod.remoteId}
            serverOrigin={context.serverOrigin}
            targets={context.targets}
          />
        )}
      </DialogContent>
    </Dialog>
  );
};
