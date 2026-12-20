import { Avatar, AvatarFallback } from "@deadlock-mods/ui/components/avatar";
import { User } from "@deadlock-mods/ui/icons";
import { useState } from "react";
import { cn } from "@/lib/utils";

type SteamFriendAvatarProps = {
  name?: string;
  avatarUrl?: string | null;
  className?: string;
  fallbackClassName?: string;
};

/**
 * A plain image, as Radix's AvatarImage preloads eagerly and before applying the referrer policy.
 * The initial or person icon underneath shows until it loads, and stays when it fails.
 */
export const SteamFriendAvatar = ({
  name,
  avatarUrl,
  className,
  fallbackClassName,
}: SteamFriendAvatarProps) => {
  const [failedUrl, setFailedUrl] = useState<string>();

  return (
    <Avatar className={cn("h-8 w-8", className)}>
      <AvatarFallback
        className={cn("text-muted-foreground text-xs", fallbackClassName)}>
        {name ? (
          Array.from(name)[0]?.toUpperCase()
        ) : (
          <User className='h-4 w-4' />
        )}
      </AvatarFallback>
      {avatarUrl && avatarUrl !== failedUrl && (
        <img
          alt=''
          className='absolute inset-0 size-full object-cover'
          loading='lazy'
          onError={() => setFailedUrl(avatarUrl)}
          referrerPolicy='no-referrer'
          src={avatarUrl}
        />
      )}
    </Avatar>
  );
};
