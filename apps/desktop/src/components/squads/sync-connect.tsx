import { Button } from "@deadlock-mods/ui/components/button";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { usePendingJoin } from "@/lib/squads/pending-join";
import { syncServerStatus } from "@/lib/sync/server-status";
import { useSyncLogin, useSyncServerInfo } from "@/lib/sync/use-sync-auth";
import { SyncConsentDialog } from "./sync-consent-dialog";
import { useSignInFailure } from "./use-sign-in-failure";

export const SyncConnect = ({ serverOrigin }: { serverOrigin: string }) => {
  const { t } = useTranslation();
  const [consentChoice, setConsentChoice] = useState<boolean | null>(null);
  const login = useSyncLogin();
  const failure = useSignInFailure(serverOrigin);
  const serverReady =
    syncServerStatus(useSyncServerInfo(serverOrigin)) === "connected";
  const joining = usePendingJoin(
    ({ pending }) =>
      pending?.confirmed === true && pending.origin === serverOrigin,
  );
  // An invite the user chose to use goes straight to sign-in once the server answers.
  const consentOpen = consentChoice ?? (joining && serverReady && login.isIdle);

  const confirm = () => {
    setConsentChoice(false);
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
      <div className='max-w-prose space-y-1'>
        <p className='text-muted-foreground text-sm'>
          {t("squads.connect.description", {
            host: new URL(serverOrigin).host,
          })}
        </p>
        {joining && (
          <p className='text-sm'>{t("squads.connect.joinAfterSignIn")}</p>
        )}
      </div>
      <Button
        disabled={login.isPending || !serverReady}
        onClick={() => setConsentChoice(true)}>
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
        onOpenChange={setConsentChoice}
        open={consentOpen}
        serverOrigin={serverOrigin}
      />
    </div>
  );
};
