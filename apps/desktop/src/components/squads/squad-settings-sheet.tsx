import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@deadlock-mods/ui/components/sheet";
import { XIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { AdvancedAccount } from "./advanced-account";
import { AdvancedDownloads } from "./advanced-downloads";
import { AdvancedHotSwap } from "./advanced-hot-swap";
import { AdvancedPrivacy } from "./advanced-privacy";
import { AdvancedReceiving } from "./advanced-receiving";
import { AdvancedSharing } from "./advanced-sharing";

type SquadSettingsSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export const SquadSettingsSheet = ({
  open,
  onOpenChange,
}: SquadSettingsSheetProps) => {
  const { t } = useTranslation();

  return (
    <Sheet onOpenChange={onOpenChange} open={open}>
      <SheetContent
        className='flex w-[480px] flex-col gap-0 bg-[#171412] p-0 sm:max-w-[480px]'
        hideClose
        side='right'>
        <SheetHeader className='flex-row items-center justify-between space-y-0 border-border border-b px-6 py-5'>
          <SheetTitle className='font-bold text-lg leading-[1.2]'>
            {t("squads.settings.sheet.title")}
          </SheetTitle>
          <SheetDescription className='sr-only'>
            {t("squads.settings.sheet.description")}
          </SheetDescription>
          <SheetClose
            aria-label={t("common.close")}
            className='rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'>
            <XIcon className='size-[18px]' />
          </SheetClose>
        </SheetHeader>
        <div className='flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-6 pt-2 pb-6 [&>*]:shrink-0'>
          <AdvancedSharing />
          <AdvancedPrivacy />
          <AdvancedReceiving />
          <AdvancedDownloads />
          <AdvancedHotSwap />
          <AdvancedAccount />
        </div>
      </SheetContent>
    </Sheet>
  );
};
