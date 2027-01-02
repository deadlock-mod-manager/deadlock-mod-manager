import { Button } from "@deadlock-mods/ui/components/button";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/hooks/use-auth";
import type { ModsCollection } from "@/lib/mods/mod-detail-navigation";
import { useFriendMods } from "@/lib/squads/use-friend-mods";
import { FriendModsGrid } from "./friend-mods-grid";
import { FriendModsMessage } from "./friend-mods-message";

type FriendModsContentProps = { userId: string; collection: ModsCollection };

export const FriendModsContent = ({
  userId,
  collection,
}: FriendModsContentProps) => {
  const { t } = useTranslation();
  const auth = useAuth();
  const friendMods = useFriendMods();

  if (!auth.isLoading && !auth.isAuthenticated) {
    return <FriendModsMessage title={t("friends.errors.unauthorized")} />;
  }
  if (friendMods.isPending) {
    return (
      <p className='text-muted-foreground text-sm' role='status'>
        {t("friends.mods.loading")}
      </p>
    );
  }
  if (!friendMods.data) {
    return (
      <FriendModsMessage title={t("friends.mods.loadFailed")}>
        <Button onClick={() => friendMods.refetch()} variant='outline'>
          {t("errors.tryAgain")}
        </Button>
      </FriendModsMessage>
    );
  }

  const friend = friendMods.data.friends.find(
    (entry) => entry.userId === userId,
  );
  if (!friend) {
    return (
      <FriendModsMessage
        description={t("friends.mods.notSharedDescription")}
        title={t("friends.mods.notShared")}
      />
    );
  }
  const { remoteIds } = friend;
  if (!remoteIds || remoteIds.length === 0) {
    return (
      <FriendModsMessage
        title={t(remoteIds ? "friends.mods.none" : "friends.mods.notSent", {
          name: friend.name,
        })}
      />
    );
  }
  return (
    <FriendModsGrid collection={collection} friend={{ ...friend, remoteIds }} />
  );
};
