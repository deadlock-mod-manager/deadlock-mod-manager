import { useTranslation } from "react-i18next";
import { Navigate } from "react-router";
import { JoinLinkDialog } from "@/components/squads/join-link-dialog";
import { SquadsServer } from "@/components/squads/squads-server";
import { SquadsSetup } from "@/components/squads/squads-setup";
import { SquadsSteps } from "@/components/squads/squads-steps";
import PageTitle from "@/components/shared/page-title";
import { useExperimentalFeature } from "@/hooks/use-experimental-feature";
import { usePersistedStore } from "@/lib/store";
import { syncServerHost } from "@/lib/sync/server-url";

const Squads = () => {
  const { t } = useTranslation();
  const enabled = useExperimentalFeature("squads");
  const serverOrigin = usePersistedStore((state) => state.syncServerUrl);
  if (!enabled) return <Navigate replace to='/' />;

  return (
    <div className='h-full w-full overflow-y-auto pr-2 pb-8 pl-4'>
      <PageTitle
        subtitle={t("squads.page.subtitle")}
        title={t("squads.page.title")}
      />
      <div className='mt-5 flex flex-col gap-4'>
        {serverOrigin === null || syncServerHost(serverOrigin) === null ? (
          <SquadsSteps current='connect'>
            <SquadsSetup savedAddressInvalid={serverOrigin !== null} />
          </SquadsSteps>
        ) : (
          <SquadsServer key={serverOrigin} serverOrigin={serverOrigin} />
        )}
      </div>
      <JoinLinkDialog />
    </div>
  );
};

export default Squads;
