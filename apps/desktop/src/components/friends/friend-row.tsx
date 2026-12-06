import type { Friend } from "@deadlock-mods/shared";
import { Badge } from "@deadlock-mods/ui/components/badge";
import { Button } from "@deadlock-mods/ui/components/button";
import { UserMinus } from "@deadlock-mods/ui/icons";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ConfirmSquadActionDialog } from "@/components/squads/confirm-squad-action-dialog";
import { MemberActivity } from "@/components/squads/member-activity";
import { SteamFriendAvatar } from "@/components/squads/steam-friend-avatar";
import { useRemoveFriend } from "@/lib/squads/use-friends";
import { cn } from "@/lib/utils";

export const FriendRow = ({ friend }: { friend: Friend }) => {
  const { t } = useTranslation();
  const remove = useRemoveFriend();
  const [confirming, setConfirming] = useState(false);
  const status = friend.inGame
    ? "friends.status.inGame"
    : friend.online
      ? "friends.status.online"
      : "friends.status.offline";
  const removeLabel = t("friends.remove", { name: friend.name });

  return (
    <li className='group flex items-center gap-3 py-2'>
      <div className='relative'>
        <SteamFriendAvatar avatarUrl={friend.avatarUrl} name={friend.name} />
        <span
          aria-label={t(status)}
          role='img'
          title={t(status)}
          className={cn(
            "absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-background",
            friend.inGame
              ? "bg-primary"
              : friend.online
                ? "bg-green-500"
                : "bg-muted-foreground/40",
          )}
        />
      </div>
      <div className='min-w-0 flex-1'>
        <div className='flex min-w-0 items-center gap-2'>
          <p className='truncate font-medium text-sm'>{friend.name}</p>
          {friend.playingWithMe && (
            <Badge className='shrink-0' variant='secondary'>
              {t("friends.playingWithYou")}
            </Badge>
          )}
        </div>
        {friend.inGame ? (
          <MemberActivity activity={friend.activity} />
        ) : (
          <p className='text-muted-foreground text-xs'>{t(status)}</p>
        )}
      </div>
      <Button
        aria-label={removeLabel}
        className='opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'
        disabled={remove.isPending}
        onClick={() => setConfirming(true)}
        size='icon'
        title={removeLabel}
        variant='ghost'>
        <UserMinus className='size-4' />
      </Button>
      <ConfirmSquadActionDialog
        actionLabel={t("friends.removeConfirm.action")}
        description={t("friends.removeConfirm.description")}
        onConfirm={() => remove.mutate(friend.steamId)}
        onOpenChange={setConfirming}
        open={confirming}
        title={t("friends.removeConfirm.title", { name: friend.name })}
      />
    </li>
  );
};
