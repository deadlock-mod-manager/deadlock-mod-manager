import { useTranslation } from "react-i18next";
import { AdvancedDiscoverable } from "./advanced-discoverable";
import { AdvancedDisplayName } from "./advanced-display-name";
import { AdvancedGroup } from "./advanced-group";
import { AdvancedServer } from "./advanced-server";

type AdvancedAccountProps = {
  serverOrigin: string;
  signedIn: boolean;
};

export const AdvancedAccount = ({
  serverOrigin,
  signedIn,
}: AdvancedAccountProps) => {
  const { t } = useTranslation();

  return (
    <AdvancedGroup
      description={t("squads.advanced.account.description")}
      id='squads-advanced-account'
      title={t("squads.advanced.account.title")}>
      {signedIn && <AdvancedDisplayName serverOrigin={serverOrigin} />}
      {signedIn && <AdvancedDiscoverable serverOrigin={serverOrigin} />}
      <AdvancedServer serverOrigin={serverOrigin} signedIn={signedIn} />
    </AdvancedGroup>
  );
};
