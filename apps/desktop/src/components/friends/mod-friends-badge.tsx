import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { useTranslation } from "react-i18next";
import { SteamFriendAvatar } from "@/components/squads/steam-friend-avatar";
import { useModFriends } from "@/lib/squads/use-friend-mods";
import { cn } from "@/lib/utils";

const MAX_AVATARS = 3;

type ModFriendsBadgeProps = { remoteId: string; className?: string };

/** Which friends use the mod; nothing when none does. */
export const ModFriendsBadge = ({
  remoteId,
  className,
}: ModFriendsBadgeProps) => {
  const { t, i18n } = useTranslation();
  const friends = useModFriends(remoteId);
  const [first] = friends;
  if (!first) return null;

  const names = new Intl.ListFormat(i18n.language, {
    type: "conjunction",
  }).format(friends.map((friend) => friend.name));

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          className={cn(
            "flex min-w-0 items-center gap-1.5 rounded-full border border-white/10 bg-black/75 py-0.5 pr-2.5 pl-0.5 font-medium text-white text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            className,
          )}
          data-testid='mod-friends'
          tabIndex={0}>
          <span aria-hidden className='flex shrink-0 -space-x-1.5'>
            {friends.slice(0, MAX_AVATARS).map((friend) => (
              <SteamFriendAvatar
                avatarUrl={friend.avatarUrl}
                className='size-5 ring-1 ring-black'
                fallbackClassName='bg-secondary font-bold text-[10px] text-foreground'
                key={friend.userId}
                name={friend.name}
              />
            ))}
          </span>
          <span className='truncate'>
            {t("friends.mods.usedBy", { names: first.name })}
          </span>
          {friends.length > 1 && (
            <span className='shrink-0 tabular-nums'>+{friends.length - 1}</span>
          )}
        </div>
      </TooltipTrigger>
      <TooltipContent className='max-w-xs'>
        {t("friends.mods.usedBy", { names })}
      </TooltipContent>
    </Tooltip>
  );
};
