import type { FriendRequestV3 } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { Check, X } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import { SteamFriendAvatar } from "@/components/squads/steam-friend-avatar";
import {
  useAcceptFriendRequest,
  useDeleteFriendRequest,
} from "@/lib/squads/use-friends";

export const FriendRequestRow = ({
  request,
  incoming,
}: {
  request: FriendRequestV3;
  incoming: boolean;
}) => {
  const { t } = useTranslation();
  const accept = useAcceptFriendRequest();
  const remove = useDeleteFriendRequest();
  const busy = accept.isPending || remove.isPending;
  const removeLabel = t(
    incoming ? "friends.requests.decline" : "friends.requests.withdraw",
    { name: request.name },
  );

  return (
    <li className='flex items-center gap-3 py-2'>
      <SteamFriendAvatar avatarUrl={request.avatarUrl} name={request.name} />
      <p className='min-w-0 flex-1 truncate text-sm'>{request.name}</p>
      {incoming && (
        <Button
          aria-label={t("friends.requests.accept", { name: request.name })}
          className='text-muted-foreground hover:text-foreground'
          disabled={busy}
          onClick={() => accept.mutate(request.id)}
          size='icon'
          title={t("friends.requests.accept", { name: request.name })}
          variant='transparent'>
          <Check className='size-4' />
        </Button>
      )}
      <Button
        aria-label={removeLabel}
        className='text-muted-foreground hover:text-foreground'
        disabled={busy}
        onClick={() => remove.mutate(request.id)}
        size='icon'
        title={removeLabel}
        variant='transparent'>
        <X className='size-4' />
      </Button>
    </li>
  );
};
