import { Button } from "@deadlock-mods/ui/components/button";
import { Package } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { friendModsPath } from "@/lib/squads/friend-mods-path";
import { useSharedModsOf } from "@/lib/squads/use-friend-mods";

type FriendModsButtonProps = { userId: string; name: string };

/** Opens a friend's mods; nothing when they don't share them. */
export const FriendModsButton = ({ userId, name }: FriendModsButtonProps) => {
  const { t } = useTranslation();
  const shared = useSharedModsOf(userId);
  if (!shared) return null;
  const label = t("friends.mods.title", { name });

  return (
    <Button
      asChild
      className='h-7 shrink-0 gap-1.5 px-2 text-xs shadow-none'
      size='sm'
      variant='outline'>
      <Link aria-label={label} title={label} to={friendModsPath(userId)}>
        <Package aria-hidden className='size-3.5' />
        {shared.remoteIds && (
          <span className='tabular-nums'>{shared.remoteIds.length}</span>
        )}
      </Link>
    </Button>
  );
};
