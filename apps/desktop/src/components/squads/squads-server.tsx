import { useTranslation } from "react-i18next";
import { WardrobeEntry } from "@/components/wardrobe/wardrobe-entry";
import { isDmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
import { syncServerStatus } from "@/lib/sync/server-status";
import {
  useSyncLoginStatus,
  useSyncServerInfo,
} from "@/lib/sync/use-sync-auth";
import { RecheckServerButton } from "./recheck-server-button";
import { DmmConnect } from "./dmm-connect";
import { SquadList } from "./squad-list";
import { SquadsAdvanced } from "./squads-advanced";
import { SquadsHeader } from "./squads-header";
import { SquadsSteps } from "./squads-steps";
import { SyncConnect } from "./sync-connect";

export const SquadsServer = ({ serverOrigin }: { serverOrigin: string }) => {
  const { t } = useTranslation();
  const dmm = isDmmSquadsOrigin(serverOrigin);
  const status = useSyncLoginStatus(serverOrigin);
  const server = syncServerStatus(useSyncServerInfo(serverOrigin));
  const steamId = status.data?.signedIn ? status.data.steamId : null;
  const host = dmm ? t("squads.dmm.host") : new URL(serverOrigin).host;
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
              {dmm ? (
                <DmmConnect />
              ) : (
                <SyncConnect serverOrigin={serverOrigin} />
              )}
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
