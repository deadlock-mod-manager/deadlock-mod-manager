import { useTranslation } from "react-i18next";
import { isDmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
import { syncServerStatus } from "@/lib/sync/server-status";
import {
  useSyncLoginStatus,
  useSyncServerInfo,
} from "@/lib/sync/use-sync-auth";
import { DmmConnect } from "./dmm-connect";
import { SquadList } from "./squad-list";
import { SquadsSessionProvider } from "./squads-session-provider";
import { SyncConnect } from "./sync-connect";
import PageHeading from "@/components/shared/page-heading";

export const SquadsServer = ({ serverOrigin }: { serverOrigin: string }) => {
  const { t } = useTranslation();
  const dmm = isDmmSquadsOrigin(serverOrigin);
  const status = useSyncLoginStatus(serverOrigin);
  const server = syncServerStatus(useSyncServerInfo(serverOrigin));
  const steamId = status.data?.signedIn ? status.data.steamId : null;
  const host = dmm ? t("squads.dmm.host") : new URL(serverOrigin).host;

  if (steamId !== null) {
    return (
      <SquadsSessionProvider serverOrigin={serverOrigin} steamId={steamId}>
        <SquadList connection={server} host={host} />
      </SquadsSessionProvider>
    );
  }

  return (
    <>
      <PageHeading className='leading-tight'>
        {t("squads.page.title")}
      </PageHeading>
      {!status.isPending &&
        (dmm ? <DmmConnect /> : <SyncConnect serverOrigin={serverOrigin} />)}
    </>
  );
};
