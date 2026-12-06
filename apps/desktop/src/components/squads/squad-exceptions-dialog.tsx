import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { useTranslation } from "react-i18next";
import { SquadExceptions } from "./squad-exceptions";

type SquadExceptionsDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serverOrigin: string;
};

export const SquadExceptionsDialog = ({
  open,
  onOpenChange,
  serverOrigin,
}: SquadExceptionsDialogProps) => {
  const { t } = useTranslation();

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className='max-h-[85vh] gap-0 overflow-y-auto rounded-[12px] border-white/[0.06] bg-[#171412] p-0 sm:max-w-md sm:rounded-[12px] [&>button]:top-[14px] [&>button]:right-[15px] [&>button]:text-muted-foreground [&>button]:opacity-100'>
        <DialogHeader className='border-border border-b px-[15px] py-[13px] text-left'>
          <DialogTitle className='font-bold text-[15px] leading-5 tracking-normal'>
            {t("squads.redesign.c.exceptions.title")}
          </DialogTitle>
          <DialogDescription className='sr-only'>
            {t("squads.redesign.c.exceptions.dialogDescription")}
          </DialogDescription>
        </DialogHeader>
        <SquadExceptions serverOrigin={serverOrigin} />
      </DialogContent>
    </Dialog>
  );
};
