import { useState } from "react";
import { usePendingJoin } from "@/lib/squads/pending-join";
import { useChangeSyncServer } from "@/lib/squads/use-change-sync-server";
import { useRecheckSyncServer } from "@/lib/squads/use-squads";
import { syncServerStatus } from "@/lib/sync/server-status";
import { useSyncLogin, useSyncServerInfo } from "@/lib/sync/use-sync-auth";
import { SyncConnectCard } from "./sync-connect-card";
import { SyncConnectWaiting } from "./sync-connect-waiting";
import { SyncConsentDialog } from "./sync-consent-dialog";
import { SyncServerDown } from "./sync-server-down";
import { SyncSignInFailureCard } from "./sync-sign-in-failure-card";
import { useSignInFailure } from "./use-sign-in-failure";

export const SyncConnect = ({ serverOrigin }: { serverOrigin: string }) => {
  const [consentChoice, setConsentChoice] = useState<boolean | null>(null);
  const login = useSyncLogin();
  const changeServer = useChangeSyncServer();
  const failure = useSignInFailure(serverOrigin);
  const info = useSyncServerInfo(serverOrigin);
  const retry = useRecheckSyncServer(serverOrigin);
  const server = syncServerStatus(info);
  const serverReady = server === "connected";
  const host = new URL(serverOrigin).host;
  const joining = usePendingJoin(
    ({ pending }) =>
      pending?.confirmed === true && pending.origin === serverOrigin,
  );
  // An invite the user chose to use goes straight to sign-in once the server answers.
  const consentOpen = consentChoice ?? (joining && serverReady && login.isIdle);

  const signIn = () => {
    failure.clear();
    login.mutate(serverOrigin);
  };
  const confirm = () => {
    setConsentChoice(false);
    signIn();
  };
  const leaveServer = () => changeServer.mutate(null);

  const content = (() => {
    if (server === "unreachable" || server === "incompatibleProtocol") {
      return (
        <SyncServerDown
          changingServer={changeServer.isPending}
          checking={retry.isPending}
          host={host}
          incompatible={server === "incompatibleProtocol"}
          onChangeServer={leaveServer}
          onRetry={() => retry.mutate()}
        />
      );
    }
    const reason =
      server === "notASyncServer" ? "invalidResponse" : failure.reason;
    if (reason) {
      return (
        <SyncSignInFailureCard
          busy={login.isPending || changeServer.isPending}
          onChangeAddress={leaveServer}
          onRetry={signIn}
          reason={reason}
        />
      );
    }
    if (login.isPending || login.isSuccess) {
      return (
        <SyncConnectWaiting
          onCancel={() => login.reset()}
          onReopen={signIn}
          reopening={login.isPending}
        />
      );
    }
    return (
      <SyncConnectCard
        changingServer={changeServer.isPending}
        host={host}
        joining={joining}
        onChangeServer={leaveServer}
        onSignIn={() => setConsentChoice(true)}
        online={serverReady}
        signInDisabled={login.isPending || !serverReady}
      />
    );
  })();

  return (
    <>
      {content}
      <SyncConsentDialog
        onConfirm={confirm}
        onOpenChange={setConsentChoice}
        open={consentOpen}
        serverOrigin={serverOrigin}
      />
    </>
  );
};
