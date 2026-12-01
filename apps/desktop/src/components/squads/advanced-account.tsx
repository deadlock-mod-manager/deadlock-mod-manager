import { useTranslation } from "react-i18next";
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
      <AdvancedServer serverOrigin={serverOrigin} signedIn={signedIn} />
    </AdvancedGroup>
  );
};
