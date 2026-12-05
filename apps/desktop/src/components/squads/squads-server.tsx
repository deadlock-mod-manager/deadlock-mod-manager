import { WardrobeEntry } from "@/components/wardrobe/wardrobe-entry";
import { syncServerStatus } from "@/lib/sync/server-status";
import {
  useSyncLoginStatus,
  useSyncServerInfo,
} from "@/lib/sync/use-sync-auth";
import { RecheckServerButton } from "./recheck-server-button";
import { SquadList } from "./squad-list";
import { SquadsAdvanced } from "./squads-advanced";
import { SquadsHeader } from "./squads-header";
import { SquadsSteps } from "./squads-steps";
import { SyncConnect } from "./sync-connect";

export const SquadsServer = ({ serverOrigin }: { serverOrigin: string }) => {
  const status = useSyncLoginStatus(serverOrigin);
  const server = syncServerStatus(useSyncServerInfo(serverOrigin));
  const steamId = status.data?.signedIn ? status.data.steamId : null;
  const host = new URL(serverOrigin).host;
  const signedOut =
    server !== "connected"
      ? server
      : status.isPending
        ? "checking"
        : "signedOut";

  return (
    <>
      {steamId === null ? (
        <>
          <SquadsHeader connection={signedOut} host={host}>
            <RecheckServerButton serverOrigin={serverOrigin} />
          </SquadsHeader>
          {!status.isPending && (
            <SquadsSteps current='connect'>
              <SyncConnect serverOrigin={serverOrigin} />
            </SquadsSteps>
          )}
        </>
      ) : (
        <SquadList
          connection={server}
          host={host}
          serverOrigin={serverOrigin}
          steamId={steamId}
        />
      )}
      <WardrobeEntry />
      <SquadsAdvanced serverOrigin={serverOrigin} steamId={steamId} />
    </>
  );
};
