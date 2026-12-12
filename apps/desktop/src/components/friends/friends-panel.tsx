import { Separator } from "@deadlock-mods/ui/components/separator";
import { useTranslation } from "react-i18next";
import { useFriendRequests, useFriends } from "@/lib/squads/use-friends";
import { AddFriendForm } from "./add-friend-form";
import { FriendList } from "./friend-list";
import { FriendRequests } from "./friend-requests";
import { FriendsSquadsStatus } from "./friends-squads-status";
import { MyHeroesSection } from "./my-heroes-section";

export const FriendsPanel = ({ onNavigate }: { onNavigate: () => void }) => {
  const { t } = useTranslation();
  const friends = useFriends();
  const steamId = friends.data?.steamId ?? null;
  const requests = useFriendRequests(steamId !== null);

  if (friends.isPending) {
    return (
      <p className='text-muted-foreground text-sm'>{t("friends.loading")}</p>
    );
  }
  if (friends.isError) {
    return (
      <p className='text-destructive text-sm' role='alert'>
        {t("friends.loadFailed")}
      </p>
    );
  }
  if (steamId === null) {
    return (
      <p className='text-muted-foreground text-sm'>
        {t("friends.steamRequired")}
      </p>
    );
  }

  return (
    <div className='flex flex-col gap-5'>
      <AddFriendForm ownSteamId={steamId} />
      {requests.isError ? (
        <p className='text-destructive text-sm' role='alert'>
          {t("friends.requests.loadFailed")}
        </p>
      ) : (
        requests.data && <FriendRequests requests={requests.data} />
      )}
      <FriendList friends={friends.data.friends} />
      <Separator />
      <MyHeroesSection steamId={steamId} />
      <FriendsSquadsStatus onNavigate={onNavigate} />
    </div>
  );
};
