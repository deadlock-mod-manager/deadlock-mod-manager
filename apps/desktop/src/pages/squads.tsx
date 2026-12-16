import { Alert, AlertDescription } from "@deadlock-mods/ui/components/alert";
import { WarningIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { Navigate, useLocation } from "react-router";
import { JoinLinkDialog } from "@/components/squads/join-link-dialog";
import { SquadsIntro } from "@/components/squads/squads-intro";
import { SquadsServer } from "@/components/squads/squads-server";
import { useAuth } from "@/hooks/use-auth";
import { useExperimentalFeature } from "@/hooks/use-experimental-feature";
import {
  HOT_SWAP_SETTINGS,
  HOT_SWAP_TOGGLE_ID,
} from "@/lib/squads/hot-swap-toggle";
import { usePersistedStore } from "@/lib/store";
import { isDmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
import { syncServerHost } from "@/lib/sync/server-url";
import { cn } from "@/lib/utils";

const Squads = () => {
  const { t } = useTranslation();
  const enabled = useExperimentalFeature("squads");
  const serverOrigin = usePersistedStore((state) => state.syncServerUrl);
  const auth = useAuth();
  const { hash } = useLocation();
  if (hash === `#${HOT_SWAP_TOGGLE_ID}`) {
    return <Navigate replace to={HOT_SWAP_SETTINGS} />;
  }
  if (!enabled) return <Navigate replace to='/' />;

  const serverChosen =
    serverOrigin !== null && syncServerHost(serverOrigin) !== null;
  const dmm = isDmmSquadsOrigin(serverOrigin);
  if (dmm && auth.isLoading) return null;
  const showIntro = !serverChosen || (dmm && !auth.isAuthenticated);

  return (
    <div
      className={cn(
        "h-full w-full overflow-y-auto pb-8 pl-4",
        showIntro ? "pr-0 [scrollbar-gutter:stable]" : "pr-2",
      )}>
      <div className='flex flex-col gap-7 pt-7'>
        {showIntro && <h1 className='sr-only'>{t("squads.page.title")}</h1>}
        <Alert className='items-start' role='status' variant='warning'>
          <WarningIcon
            aria-hidden
            className='mt-0.5 size-4 shrink-0'
            weight='bold'
          />
          <AlertDescription className='min-w-0 flex-1'>
            <p className='font-medium text-foreground'>
              {t("squads.page.wip.title")}
            </p>
            <p className='mt-0.5'>{t("squads.page.wip.body")}</p>
          </AlertDescription>
        </Alert>
        {showIntro ? (
          <SquadsIntro
            savedAddressInvalid={serverOrigin !== null && !serverChosen}
          />
        ) : (
          <div className='flex flex-col gap-4'>
            <SquadsServer key={serverOrigin} serverOrigin={serverOrigin} />
          </div>
        )}
      </div>
      <JoinLinkDialog />
    </div>
  );
};

export default Squads;
