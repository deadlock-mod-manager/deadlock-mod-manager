import { Skeleton } from "@deadlock-mods/ui/components/skeleton";
import { useState } from "react";
import { FriendsButton } from "@/components/friends/friends-button";
import { FriendsSheet } from "@/components/friends/friends-sheet";
import { useAuth } from "@/hooks/use-auth";
import AuthModal from "./auth-modal";

export default function UserMenu() {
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
      <FriendsButton
        initials={initials}
        name={user.name || user.email || "User"}
        onClick={() => setFriendsOpen(true)}
        picture={user.picture}
      />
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
