import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@deadlock-mods/ui/components/avatar";
import { useTranslation } from "react-i18next";
import { useFriendRequestArrivals } from "@/lib/squads/use-friend-request-arrivals";

type FriendsButtonProps = {
  name: string;
  initials: string;
  picture?: string | null;
  onClick: () => void;
};

export const FriendsButton = ({
  name,
  initials,
  picture,
  onClick,
}: FriendsButtonProps) => {
  const { t } = useTranslation();
  const { waiting, arrivals } = useFriendRequestArrivals(onClick);
  const label =
    waiting > 0
      ? t("friends.openWaiting", { count: waiting })
      : t("friends.open");

  return (
    <button
      aria-label={label}
      className='relative cursor-pointer rounded-full ring-offset-background transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2'
      onClick={onClick}
      title={label}
      type='button'>
      <Avatar className='size-8'>
        <AvatarImage alt={name} src={picture || undefined} />
        <AvatarFallback className='text-xs'>{initials}</AvatarFallback>
      </Avatar>
      {waiting > 0 && (
        <span aria-hidden className='absolute -top-0.5 -right-0.5 size-2.5'>
          {arrivals > 0 && (
            <span
              className='absolute inset-0 rounded-full bg-primary motion-safe:animate-ping motion-safe:[animation-fill-mode:forwards] motion-safe:[animation-iteration-count:1] motion-reduce:hidden'
              key={arrivals}
            />
          )}
          <span className='absolute inset-0 rounded-full bg-primary ring-2 ring-background' />
        </span>
      )}
    </button>
  );
};
