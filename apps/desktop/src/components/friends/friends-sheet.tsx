import { Button } from "@deadlock-mods/ui/components/button";
import { ScrollArea } from "@deadlock-mods/ui/components/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@deadlock-mods/ui/components/sheet";
import { LogOut } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import { FriendsPanel } from "./friends-panel";

type FriendsSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userName: string;
  onSignOut: () => void;
};

export const FriendsSheet = ({
  open,
  onOpenChange,
  userName,
  onSignOut,
}: FriendsSheetProps) => {
  const { t } = useTranslation();

  return (
    <Sheet onOpenChange={onOpenChange} open={open}>
      <SheetContent
        className='flex w-80 flex-col gap-4 sm:max-w-sm'
        side='right'>
        <SheetHeader>
          <SheetTitle>{t("friends.title")}</SheetTitle>
          <SheetDescription>
            {t("friends.signedInAs", { name: userName })}
          </SheetDescription>
        </SheetHeader>
        <ScrollArea className='-mr-4 min-h-0 flex-1 pr-4'>
          <FriendsPanel onNavigate={() => onOpenChange(false)} />
        </ScrollArea>
        <Button
          className='self-start'
          icon={<LogOut className='size-4' />}
          onClick={onSignOut}
          size='sm'
          variant='ghost'>
          {t("auth.signOut", "Sign out")}
        </Button>
      </SheetContent>
    </Sheet>
  );
};
