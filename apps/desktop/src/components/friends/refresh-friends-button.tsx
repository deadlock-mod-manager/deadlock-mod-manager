import { Button } from "@deadlock-mods/ui/components/button";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useRefreshFriends } from "@/lib/squads/use-friends";
import { cn } from "@/lib/utils";

export const RefreshFriendsButton = () => {
  const { t } = useTranslation();
  const refresh = useRefreshFriends();
  const label = t("friends.refresh");

  return (
    <Button
      aria-label={label}
      className='size-7 text-muted-foreground hover:text-foreground'
      disabled={refresh.isPending}
      onClick={() => refresh.mutate()}
      size='icon'
      title={label}
      type='button'
      variant='transparent'>
      <ArrowsClockwiseIcon
        aria-hidden
        className={cn(
          "size-4",
          refresh.isPending && "motion-safe:animate-spin",
        )}
      />
    </Button>
  );
};
