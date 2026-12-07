import { ListBulletsIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AdvancedButton } from "./advanced-button";
import { AdvancedRow } from "./advanced-row";
import { useSquadExceptions } from "./squad-exceptions-entries";
import { SquadExceptionsDialog } from "./squad-exceptions-dialog";

export const AdvancedExceptions = () => {
  const { t } = useTranslation();
  const { kept, refused, off } = useSquadExceptions();
  const [open, setOpen] = useState(false);
  const counts = [
    { kind: "kept", count: kept.length },
    { kind: "refused", count: refused.length },
    { kind: "off", count: off.length },
  ]
    .filter(({ count }) => count > 0)
    .map(({ kind, count }) =>
      t(`squads.settings.exceptions.${kind}`, { count }),
    );

  return (
    <>
      <AdvancedRow
        control={
          <AdvancedButton
            icon={ListBulletsIcon}
            id='squads-manage-exceptions'
            onClick={() => setOpen(true)}>
            {t("squads.settings.exceptions.manage")}
          </AdvancedButton>
        }
        description={
          counts.length > 0
            ? counts.join(", ")
            : t("squads.settings.exceptions.none")
        }
        title={t("squads.settings.exceptions.title")}
      />
      <SquadExceptionsDialog onOpenChange={setOpen} open={open} />
    </>
  );
};
