import { syncServerStatus } from "@/lib/sync/server-status";
import {
  useSyncLoginStatus,
  useSyncServerInfo,
} from "@/lib/sync/use-sync-auth";
import { RecheckServerButton } from "./recheck-server-button";
import { SquadsAdvanced } from "./squads-advanced";
import { SquadsHeader } from "./squads-header";
import { SquadsSteps } from "./squads-steps";
import { SyncConnect } from "./sync-connect";

export const SquadsServer = ({ serverOrigin }: { serverOrigin: string }) => {
  const status = useSyncLoginStatus(serverOrigin);
  const server = syncServerStatus(useSyncServerInfo(serverOrigin));
  const steamId = status.data?.signedIn ? status.data.steamId : null;
  const signedOut =
    server !== "connected"
      ? server
      : status.isPending
        ? "checking"
        : "signedOut";

  return (
    <>
      <SquadsHeader
        connection={steamId === null ? signedOut : server}
        host={new URL(serverOrigin).host}>
        <RecheckServerButton serverOrigin={serverOrigin} />
      </SquadsHeader>
      {steamId === null && !status.isPending && (
        <SquadsSteps current='connect'>
          <SyncConnect serverOrigin={serverOrigin} />
        </SquadsSteps>
      )}
      <SquadsAdvanced serverOrigin={serverOrigin} steamId={steamId} />
    </>
  );
};
