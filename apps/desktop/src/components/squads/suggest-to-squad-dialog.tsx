import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { useTranslation } from "react-i18next";
import type { SuggestableMod } from "@/lib/squads/suggest-targets";
import { useSuggestTargets } from "@/lib/squads/use-suggest-targets";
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
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("squads.suggest.action")}</DialogTitle>
          <DialogDescription>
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
