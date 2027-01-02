import { UsersIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { SteamFriendAvatar } from "@/components/squads/steam-friend-avatar";
import type { ModsCollection } from "@/lib/mods/mod-detail-navigation";
import { friendModsPath } from "@/lib/squads/friend-mods-path";
import { useModFriends } from "@/lib/squads/use-friend-mods";

type ModFriendsSectionProps = { remoteId: string; collection: ModsCollection };

/** The friends who use the mod, each linking to the rest of their mods. */
export const ModFriendsSection = ({
  remoteId,
  collection,
}: ModFriendsSectionProps) => {
  const { t } = useTranslation();
  const friends = useModFriends(remoteId);
  if (friends.length === 0) return null;

  return (
    <section
      aria-labelledby='mod-friends-title'
      className='flex flex-wrap items-center gap-x-3 gap-y-2 px-6 pb-2'>
      <h3
        className='flex items-center gap-2 text-muted-foreground text-sm'
        id='mod-friends-title'>
        <UsersIcon aria-hidden className='size-4' />
        {t("friends.mods.usedByFriends")}
      </h3>
      <ul className='flex min-w-0 flex-wrap gap-2'>
        {friends.map((friend) => (
          <li className='min-w-0' key={friend.userId}>
            <Link
              className='flex min-w-0 items-center gap-2 rounded-full border bg-muted/30 py-1 pr-3 pl-1 font-medium text-sm transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
              state={{ collection }}
              title={t("friends.mods.title", { name: friend.name })}
              to={friendModsPath(friend.userId)}>
              <SteamFriendAvatar
                avatarUrl={friend.avatarUrl}
                className='size-6'
                name={friend.name}
              />
              <span className='truncate'>{friend.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
};
