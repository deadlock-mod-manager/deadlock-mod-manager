import { Button } from "@deadlock-mods/ui/components/button";
import { useTranslation } from "react-i18next";
import AuthModal from "@/components/user/auth-modal";
import { useAuth } from "@/hooks/use-auth";

/** Squads over the DMM API need a DMM sign-in with a linked Steam account. */
export const DmmConnect = () => {
  const { t } = useTranslation();
  const { isAuthenticated, logout } = useAuth();

  return (
    <div className='flex max-w-prose flex-col items-start gap-3'>
      <p className='text-muted-foreground text-sm'>
        {t(
          isAuthenticated
            ? "squads.dmm.steamRequired"
            : "squads.dmm.connectDescription",
        )}
      </p>
      {isAuthenticated ? (
        <Button onClick={() => void logout()} variant='outline'>
          {t("auth.signOut", "Sign out")}
        </Button>
      ) : (
        <AuthModal prominent />
      )}
    </div>
  );
};
