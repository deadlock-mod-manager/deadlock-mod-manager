import { EyeIcon, EyeSlashIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AdvancedButton } from "./advanced-button";
import { AdvancedRow } from "./advanced-row";
import { useSquadsSession } from "./squads-session-context";

const SERVER_KNOWS = [
  "steamId",
  "name",
  "skins",
  "mains",
  "activity",
  "squads",
  "picks",
  "invitations",
  "visibility",
] as const;

const LIST_ID = "squads-server-knows";

export const AdvancedServerKnows = () => {
  const { t } = useTranslation();
  const { serverOrigin } = useSquadsSession();
  const [open, setOpen] = useState(false);
  const ToggleIcon = open ? EyeSlashIcon : EyeIcon;

  return (
    <AdvancedRow
      control={
        <AdvancedButton
          aria-controls={LIST_ID}
          aria-expanded={open}
          icon={ToggleIcon}
          onClick={() => setOpen(!open)}>
          {t(
            open
              ? "squads.settings.serverKnows.hide"
              : "squads.settings.serverKnows.details",
          )}
        </AdvancedButton>
      }
      description={t("squads.settings.serverKnows.summary")}
      title={t("squads.settings.serverKnows.title")}>
      {open && (
        <div className='space-y-1' id={LIST_ID}>
          <p className='font-semibold text-xs'>
            {t("squads.advanced.serverKnows", {
              host: new URL(serverOrigin).host,
            })}
          </p>
          <ul className='list-disc space-y-1 pl-5 text-muted-foreground text-xs'>
            {SERVER_KNOWS.map((item) => (
              <li key={item}>{t(`squads.advanced.known.${item}`)}</li>
            ))}
          </ul>
        </div>
      )}
    </AdvancedRow>
  );
};
