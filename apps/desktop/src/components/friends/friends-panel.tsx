import { Separator } from "@deadlock-mods/ui/components/separator";
import { useTranslation } from "react-i18next";
import {
  useFriendRequests,
  useFriends,
  useFriendsMe,
} from "@/lib/squads/use-friends";
import { AccountLinkAction } from "./account-link-action";
import { AddFriendForm } from "./add-friend-form";
import { FriendList } from "./friend-list";
import { FriendRequests } from "./friend-requests";
import { FriendsSquadsStatus } from "./friends-squads-status";
import { HowFriendsAddYou } from "./how-friends-add-you";
import { ModsSharingSwitch } from "./mods-sharing-switch";
import { MyHeroesSection } from "./my-heroes-section";
import { StatusCallout } from "./status-callout";

export const FriendsPanel = ({ onNavigate }: { onNavigate: () => void }) => {
  const { t } = useTranslation();
  const me = useFriendsMe();
  const friends = useFriends();
  const requests = useFriendRequests();

  if (me.isPending || friends.isPending) {
    return (
      <p className='text-muted-foreground text-sm'>{t("friends.loading")}</p>
    );
  }
  if (me.isError || friends.isError) {
    return (
      <p className='text-destructive text-sm' role='alert'>
        {t("friends.loadFailed")}
      </p>
    );
  }
  const { steamId } = me.data;

  return (
    <div className='flex flex-col gap-5'>
      {steamId === null && (
        <StatusCallout>
          <p>{t("friends.steamOptional")}</p>
          <AccountLinkAction
            label={t("friends.linkSteam")}
            provider='steam'
            variant='default'
          />
        </StatusCallout>
      )}
      <AddFriendForm me={me.data} />
      {requests.isError ? (
        <p className='text-destructive text-sm' role='alert'>
          {t("friends.requests.loadFailed")}
        </p>
      ) : (
        requests.data && <FriendRequests requests={requests.data} />
      )}
      <FriendList friends={friends.data.friends} />
      <HowFriendsAddYou me={me.data} />
      <Separator />
      <ModsSharingSwitch me={me.data} />
      <MyHeroesSection steamId={steamId} />
      {steamId !== null && <FriendsSquadsStatus onNavigate={onNavigate} />}
    </div>
  );
};
