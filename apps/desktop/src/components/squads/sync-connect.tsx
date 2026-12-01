import { Button } from "@deadlock-mods/ui/components/button";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { syncServerStatus } from "@/lib/sync/server-status";
import { useSyncLogin, useSyncServerInfo } from "@/lib/sync/use-sync-auth";
import { SyncConsentDialog } from "./sync-consent-dialog";
import { useSignInFailure } from "./use-sign-in-failure";

export const SyncConnect = ({ serverOrigin }: { serverOrigin: string }) => {
  const { t } = useTranslation();
  const [consentOpen, setConsentOpen] = useState(false);
  const login = useSyncLogin();
  const failure = useSignInFailure(serverOrigin);
  const serverReady =
    syncServerStatus(useSyncServerInfo(serverOrigin)) === "connected";

  const confirm = () => {
    setConsentOpen(false);
    failure.clear();
    login.mutate(serverOrigin);
  };

  const message = failure.reason
    ? t(`squads.connect.failed.${failure.reason}`)
    : login.isSuccess
      ? t("squads.connect.waiting")
      : null;

  return (
    <div className='flex flex-col items-start gap-3'>
      <p className='max-w-prose text-muted-foreground text-sm'>
        {t("squads.connect.description", {
          host: new URL(serverOrigin).host,
        })}
      </p>
      <Button
        disabled={login.isPending || !serverReady}
        onClick={() => setConsentOpen(true)}>
        {t("squads.connect.signIn")}
      </Button>
      {!serverReady && (
        <p className='text-muted-foreground text-sm'>
          {t("squads.connect.serverNotReady")}
        </p>
      )}
      {message && (
        <p
          className={
            failure.reason
              ? "text-destructive text-sm"
              : "text-muted-foreground text-sm"
          }
          role={failure.reason ? "alert" : "status"}>
          {message}
        </p>
      )}
      <SyncConsentDialog
        onConfirm={confirm}
        onOpenChange={setConsentOpen}
        open={consentOpen}
        serverOrigin={serverOrigin}
      />
    </div>
  );
};
