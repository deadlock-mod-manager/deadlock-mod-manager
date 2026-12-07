import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import type { ReactNode } from "react";
import { SQUAD_DIALOG } from "./squad-dialog-classes";
import { SquadDialogIcon } from "./squad-dialog-icon";

type SquadPromptDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  icon: ReactNode;
  tone?: "default" | "danger";
  title: string;
  description: string;
  children?: ReactNode;
  footer: ReactNode;
};

export const SquadPromptDialog = ({
  open,
  onOpenChange,
  icon,
  tone,
  title,
  description,
  children,
  footer,
}: SquadPromptDialogProps) => (
  <Dialog onOpenChange={onOpenChange} open={open}>
    <DialogContent className={SQUAD_DIALOG.content}>
      <DialogHeader className={SQUAD_DIALOG.header}>
        <div className={SQUAD_DIALOG.titleRow}>
          <SquadDialogIcon tone={tone}>{icon}</SquadDialogIcon>
          <DialogTitle className={SQUAD_DIALOG.title}>{title}</DialogTitle>
        </div>
        <DialogDescription className={SQUAD_DIALOG.description}>
          {description}
        </DialogDescription>
      </DialogHeader>
      {children && <div className={SQUAD_DIALOG.body}>{children}</div>}
      <DialogFooter className={SQUAD_DIALOG.footer}>{footer}</DialogFooter>
    </DialogContent>
  </Dialog>
);
