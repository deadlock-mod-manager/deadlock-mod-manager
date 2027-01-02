import type { FriendV3 } from "@deadlock-mods/shared";
import { Badge } from "@deadlock-mods/ui/components/badge";
import { Button } from "@deadlock-mods/ui/components/button";
import { UserMinus } from "@deadlock-mods/ui/icons";
import { UserMinusIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SquadConfirmDialog } from "@/components/squads/squad-confirm-dialog";
import { MemberActivity } from "@/components/squads/member-activity";
import { SteamFriendAvatar } from "@/components/squads/steam-friend-avatar";
import type { MemberStatus } from "@/lib/squads/presence";
import { useRemoveFriend } from "@/lib/squads/use-friends";
import { cn } from "@/lib/utils";
import { FriendModsButton } from "./friend-mods-button";

const STATUS = {
  playing: { label: "friends.status.inGame", dot: "bg-primary" },
  online: { label: "friends.status.online", dot: "bg-green-500" },
  offline: {
    label: "friends.status.offline",
    dot: "bg-muted-foreground/40",
  },
} as const satisfies Partial<
  Record<MemberStatus, { label: string; dot: string }>
>;

export const FriendRow = ({ friend }: { friend: FriendV3 }) => {
  const { t } = useTranslation();
  const remove = useRemoveFriend();
  const [confirming, setConfirming] = useState(false);
  const status: keyof typeof STATUS = friend.inGame
    ? "playing"
    : friend.online
      ? "online"
      : "offline";
  const { label: statusLabel, dot } = STATUS[status];
  const removeLabel = t("friends.remove", { name: friend.name });

  return (
    <li className='group flex items-center gap-3 py-2'>
      <div className='relative'>
        <SteamFriendAvatar avatarUrl={friend.avatarUrl} name={friend.name} />
        <span
          aria-label={t(statusLabel)}
          role='img'
          title={t(statusLabel)}
          className={cn(
            "absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-background",
            dot,
          )}
        />
      </div>
      <div className='min-w-0 flex-1'>
        <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5'>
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
          <p className='truncate text-muted-foreground text-xs'>
            {friend.steamId === null
              ? t("friends.noSteam", { status: t(statusLabel) })
              : t(statusLabel)}
          </p>
        )}
      </div>
      <FriendModsButton name={friend.name} userId={friend.userId} />
      <Button
        aria-label={removeLabel}
        className='text-muted-foreground opacity-0 hover:text-foreground group-focus-within:opacity-100 group-hover:opacity-100'
        disabled={remove.isPending}
        onClick={() => setConfirming(true)}
        size='icon'
        title={removeLabel}
        variant='transparent'>
        <UserMinus className='size-4' />
      </Button>
      <SquadConfirmDialog
        actionLabel={t("friends.removeConfirm.action")}
        description={t("friends.removeConfirm.description")}
        icon={<UserMinusIcon />}
        onConfirm={() => remove.mutate(friend.userId)}
        onOpenChange={setConfirming}
        open={confirming}
        title={t("friends.removeConfirm.title", { name: friend.name })}
        tone='danger'
      />
    </li>
  );
};
