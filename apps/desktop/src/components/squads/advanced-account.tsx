import { Button } from "@deadlock-mods/ui/components/button";
import { SignOutIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useSquadsSignOut } from "@/lib/squads/use-squads";
import { isDmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
import { AdvancedDisplayName } from "./advanced-display-name";
import { AdvancedGroup } from "./advanced-group";
import { AdvancedServer } from "./advanced-server";
import { AdvancedServerKnows } from "./advanced-server-knows";

type AdvancedAccountProps = {
  serverOrigin: string;
  signedIn: boolean;
};

export const AdvancedAccount = ({
  serverOrigin,
  signedIn,
}: AdvancedAccountProps) => {
  const { t } = useTranslation();
  const signOut = useSquadsSignOut();

  return (
    <AdvancedGroup
      id='squads-settings-account'
      title={t("squads.redesign.c.groups.account")}>
      {signedIn && <AdvancedDisplayName serverOrigin={serverOrigin} />}
      <AdvancedServer serverOrigin={serverOrigin} />
      <AdvancedServerKnows serverOrigin={serverOrigin} />
      {signedIn && !isDmmSquadsOrigin(serverOrigin) && (
        <Button
          className='mt-3.5 h-auto w-fit gap-2 px-0 py-0 font-semibold text-[#F87171] text-[13px] leading-[1.2] hover:bg-transparent hover:text-[#F87171]/80'
          id='squads-sign-out'
          onClick={() => void signOut(serverOrigin)}
          variant='ghost'>
          <SignOutIcon className='h-4 w-4' />
          {t("squads.redesign.c.signOut")}
        </Button>
      )}
    </AdvancedGroup>
  );
};
