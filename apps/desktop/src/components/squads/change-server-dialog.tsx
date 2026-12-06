import { Button } from "@deadlock-mods/ui/components/button";
import { ArrowsLeftRightIcon, PlugsIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import {
  PROMPT_GHOST_BUTTON,
  PROMPT_PRIMARY_BUTTON,
} from "./prompt-button-classes";
import { SquadPromptDialog } from "./squad-prompt-dialog";

type ChangeServerDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
};

export const ChangeServerDialog = ({
  open,
  onOpenChange,
  onConfirm,
}: ChangeServerDialogProps) => {
  const { t } = useTranslation();

  return (
    <SquadPromptDialog
      description={t("squads.advanced.changeServerDescription")}
      footer={
        <>
          <Button
            className={PROMPT_GHOST_BUTTON}
            onClick={() => onOpenChange(false)}
            variant='ghost'>
            {t("squads.confirm.cancel")}
          </Button>
          <Button
            className={cn(
              PROMPT_PRIMARY_BUTTON,
              "bg-[#F87171] text-[#1A0B0B] hover:bg-[#F87171]/90",
            )}
            icon={<ArrowsLeftRightIcon />}
            onClick={() => {
              onOpenChange(false);
              onConfirm();
            }}>
            {t("squads.advanced.changeServerAction")}
          </Button>
        </>
      }
      icon={<PlugsIcon />}
      onOpenChange={onOpenChange}
      open={open}
      title={t("squads.advanced.changeServerTitle")}
      tone='danger'
    />
  );
};
