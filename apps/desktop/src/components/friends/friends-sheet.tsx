import { Button } from "@deadlock-mods/ui/components/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@deadlock-mods/ui/components/sheet";
import { LogOut } from "@deadlock-mods/ui/icons";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { SteamFriendAvatar } from "@/components/squads/steam-friend-avatar";
import { FriendsPanel } from "./friends-panel";
import { LinkedAccounts } from "./linked-accounts";

type FriendsSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userName: string;
  avatarUrl?: string | null;
  onSignOut: () => void;
};

export const FriendsSheet = ({
  open,
  onOpenChange,
  userName,
  avatarUrl,
  onSignOut,
}: FriendsSheetProps) => {
  const { t } = useTranslation();
  const { key } = useLocation();
  const previousPage = useRef(key);

  // The account menu outlives the page, including navigation from a skin picker over this sheet.
  useEffect(() => {
    if (open && previousPage.current !== key) onOpenChange(false);
    previousPage.current = key;
  }, [key, open, onOpenChange]);

  return (
    <Sheet onOpenChange={onOpenChange} open={open}>
      <SheetContent
        className='flex w-[340px] flex-col gap-0 p-0 sm:max-w-sm [&>button:last-child]:top-[22px] [&>button:last-child]:right-5'
        side='right'>
        <SheetHeader className='flex-row items-center gap-3 space-y-0 border-b px-5 py-4 pr-12 text-left'>
          <SteamFriendAvatar
            avatarUrl={avatarUrl}
            className='size-10 shrink-0'
            fallbackClassName='bg-secondary font-bold text-foreground text-sm'
            name={userName}
          />
          <div className='flex min-w-0 flex-col gap-0.5'>
            <SheetTitle className='text-base leading-tight'>
              {t("friends.title")}
            </SheetTitle>
            <SheetDescription className='truncate text-xs'>
              {t("friends.signedInAs", { name: userName })}
            </SheetDescription>
          </div>
        </SheetHeader>
        <div className='flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-5 [&>*]:shrink-0'>
          <FriendsPanel onNavigate={() => onOpenChange(false)} />
          <LinkedAccounts userName={userName} />
        </div>
        <div className='border-t px-3 py-2.5'>
          <Button
            className='text-muted-foreground hover:text-foreground'
            icon={<LogOut className='size-4' />}
            onClick={onSignOut}
            size='sm'
            variant='ghost'>
            {t("auth.signOut")}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
};
