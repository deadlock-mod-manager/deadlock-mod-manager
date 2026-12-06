import { ListBulletsIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AdvancedButton } from "./advanced-button";
import { AdvancedRow } from "./advanced-row";
import { useSquadExceptions } from "./squad-exceptions-entries";
import { SquadExceptionsDialog } from "./squad-exceptions-dialog";

export const AdvancedExceptions = ({
  serverOrigin,
}: {
  serverOrigin: string;
}) => {
  const { t } = useTranslation();
  const { kept, refused, off } = useSquadExceptions(serverOrigin);
  const [open, setOpen] = useState(false);
  const counts = [
    { kind: "kept", count: kept.length },
    { kind: "refused", count: refused.length },
    { kind: "off", count: off.length },
  ]
    .filter(({ count }) => count > 0)
    .map(({ kind, count }) =>
      t(`squads.redesign.c.exceptions.${kind}`, { count }),
    );

  return (
    <>
      <AdvancedRow
        control={
          <AdvancedButton
            icon={ListBulletsIcon}
            id='squads-manage-exceptions'
            onClick={() => setOpen(true)}>
            {t("squads.redesign.c.exceptions.manage")}
          </AdvancedButton>
        }
        description={
          counts.length > 0
            ? counts.join(", ")
            : t("squads.redesign.c.exceptions.none")
        }
        title={t("squads.redesign.c.exceptions.title")}
      />
      <SquadExceptionsDialog
        onOpenChange={setOpen}
        open={open}
        serverOrigin={serverOrigin}
      />
    </>
  );
};
