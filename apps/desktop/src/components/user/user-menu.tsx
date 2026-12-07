import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@deadlock-mods/ui/components/avatar";
import { Skeleton } from "@deadlock-mods/ui/components/skeleton";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FriendsSheet } from "@/components/friends/friends-sheet";
import { useAuth } from "@/hooks/use-auth";
import AuthModal from "./auth-modal";

export default function UserMenu() {
  const { t } = useTranslation();
  const { user, isAuthenticated, isLoading, logout } = useAuth();
  const [friendsOpen, setFriendsOpen] = useState(false);

  if (isLoading) {
    return <Skeleton className='size-8 rounded-full' />;
  }

  if (!isAuthenticated || !user) {
    return <AuthModal />;
  }

  const initials =
    user.name
      ?.split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2) ||
    user.email?.slice(0, 2).toUpperCase() ||
    "U";

  return (
    <>
      <button
        aria-label={t("friends.open")}
        className='cursor-pointer rounded-full ring-offset-background transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2'
        onClick={() => setFriendsOpen(true)}
        title={t("friends.open")}
        type='button'>
        <Avatar className='size-8'>
          <AvatarImage
            src={user.picture || undefined}
            alt={user.name || user.email || "User"}
          />
          <AvatarFallback className='text-xs'>{initials}</AvatarFallback>
        </Avatar>
      </button>
      <FriendsSheet
        onOpenChange={setFriendsOpen}
        onSignOut={() => {
          setFriendsOpen(false);
          void logout();
        }}
        avatarUrl={user.picture}
        open={friendsOpen}
        userName={user.name ?? user.email ?? ""}
      />
    </>
  );
}
