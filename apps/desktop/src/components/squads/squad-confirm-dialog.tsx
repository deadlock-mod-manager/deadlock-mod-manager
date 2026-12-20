import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SquadDialogActions } from "./squad-dialog-actions";
import { SquadPromptDialog } from "./squad-prompt-dialog";

type SquadConfirmDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  icon: ReactNode;
  /** The action button's icon when it differs from the dialog's. */
  actionIcon?: ReactNode;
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
  actionIcon = icon,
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
        <SquadDialogActions
          actionIcon={actionIcon}
          actionLabel={actionLabel}
          cancelLabel={t("squads.confirm.cancel")}
          onAction={() => {
            onOpenChange(false);
            onConfirm();
          }}
          onCancel={() => onOpenChange(false)}
          tone={tone === "danger" ? "danger" : "primary"}
        />
      }
      icon={icon}
      onOpenChange={onOpenChange}
      open={open}
      title={title}
      tone={tone}
    />
  );
};
