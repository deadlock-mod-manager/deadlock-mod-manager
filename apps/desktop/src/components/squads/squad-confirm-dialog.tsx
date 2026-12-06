import { Button } from "@deadlock-mods/ui/components/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import {
  PROMPT_GHOST_BUTTON,
  PROMPT_PRIMARY_BUTTON,
} from "./prompt-button-classes";
import { SquadPromptDialog } from "./squad-prompt-dialog";

type SquadConfirmDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  icon: ReactNode;
  title: string;
  description: string;
  actionLabel: string;
  onConfirm: () => void;
  /** Danger tints the icon and the action red, for deleting a squad or removing a member. */
  tone?: "default" | "danger";
};

export const SquadConfirmDialog = ({
  open,
  onOpenChange,
  icon,
  title,
  description,
  actionLabel,
  onConfirm,
  tone = "default",
}: SquadConfirmDialogProps) => {
  const { t } = useTranslation();

  return (
    <SquadPromptDialog
      description={description}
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
              tone === "danger" &&
                "bg-[#F87171] text-[#1A0B0B] hover:bg-[#F87171]/90",
            )}
            icon={icon}
            onClick={() => {
              onOpenChange(false);
              onConfirm();
            }}>
            {actionLabel}
          </Button>
        </>
      }
      icon={icon}
      onOpenChange={onOpenChange}
      open={open}
      title={title}
      tone={tone}
    />
  );
};
