import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { useIsMutating } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CROSSHAIR_FORM_KEY } from "./constants";
import { CrosshairForm } from "./crosshair-form";

export interface CrosshairDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const CrosshairDialog = ({
  open,
  onOpenChange,
}: CrosshairDialogProps) => {
  const { t } = useTranslation();
  const busy = useIsMutating({ mutationKey: CROSSHAIR_FORM_KEY }) > 0;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next || !busy) onOpenChange(next);
      }}>
      <DialogContent className='max-w-5xl '>
        <DialogHeader>
          <DialogTitle>{t("crosshairs.dialog.title")}</DialogTitle>
          <DialogDescription>
            {t("crosshairs.dialog.description")}
          </DialogDescription>
        </DialogHeader>
        <CrosshairForm />
      </DialogContent>
    </Dialog>
  );
};
