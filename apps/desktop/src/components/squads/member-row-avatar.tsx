import { cn } from "@/lib/utils";
import { SteamFriendAvatar } from "./steam-friend-avatar";

type MemberRowAvatarProps = {
  name: string;
  avatarUrl?: string | null;
  self?: boolean;
};

export const MemberRowAvatar = ({
  name,
  avatarUrl,
  self = false,
}: MemberRowAvatarProps) => (
  <SteamFriendAvatar
    avatarUrl={avatarUrl}
    className='size-9 shrink-0'
    fallbackClassName={cn(
      "font-bold text-[13px] text-foreground",
      self ? "bg-secondary" : "bg-secondary/60",
    )}
    name={name}
  />
);
