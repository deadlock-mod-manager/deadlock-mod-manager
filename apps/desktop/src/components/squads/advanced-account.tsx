import { Button } from "@deadlock-mods/ui/components/button";
import { SignOutIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useSquadsSignOut } from "@/lib/squads/use-squads";
import { isDmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
import { AdvancedDisplayName } from "./advanced-display-name";
import { AdvancedGroup } from "./advanced-group";
import { AdvancedServer } from "./advanced-server";
import { AdvancedServerKnows } from "./advanced-server-knows";
import { useSquadsSession } from "./squads-session-context";

export const AdvancedAccount = () => {
  const { t } = useTranslation();
  const { serverOrigin } = useSquadsSession();
  const signOut = useSquadsSignOut();

  return (
    <AdvancedGroup
      id='squads-settings-account'
      title={t("squads.settings.groups.account")}>
      <AdvancedDisplayName />
      <AdvancedServer />
      <AdvancedServerKnows />
      {!isDmmSquadsOrigin(serverOrigin) && (
        <Button
          className='mt-3.5 h-auto w-fit gap-2 px-0 py-0 font-semibold text-[rgb(var(--squad-danger))] text-[13px] leading-[1.2] hover:bg-transparent hover:text-[rgb(var(--squad-danger)/0.8)]'
          id='squads-sign-out'
          onClick={() => void signOut(serverOrigin)}
          variant='ghost'>
          <SignOutIcon className='h-4 w-4' />
          {t("squads.settings.signOut")}
        </Button>
      )}
    </AdvancedGroup>
  );
};
