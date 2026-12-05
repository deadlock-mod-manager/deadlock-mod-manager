import { Button } from "@deadlock-mods/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { useTranslation } from "react-i18next";

type SyncConsentDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serverOrigin: string;
  onConfirm: () => void;
};

export const SyncConsentDialog = ({
  open,
  onOpenChange,
  serverOrigin,
  onConfirm,
}: SyncConsentDialogProps) => {
  const { t } = useTranslation();

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {t("squads.consent.title", { host: new URL(serverOrigin).host })}
          </DialogTitle>
          <DialogDescription>
            {t("squads.consent.description")}
          </DialogDescription>
        </DialogHeader>
        <ul className='list-disc space-y-1 pl-5 text-sm'>
          <li>{t("squads.consent.steamId")}</li>
          <li>{t("squads.consent.skins")}</li>
          <li>{t("squads.consent.squads")}</li>
          <li>{t("squads.consent.name")}</li>
          <li>{t("squads.consent.activity")}</li>
        </ul>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} variant='outline'>
            {t("squads.consent.cancel")}
          </Button>
          <Button onClick={onConfirm}>{t("squads.consent.continue")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
