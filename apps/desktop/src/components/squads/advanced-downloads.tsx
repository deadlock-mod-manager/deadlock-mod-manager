import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@deadlock-mods/ui/components/select";
import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";
import {
  isLaunchMissingSkins,
  LAUNCH_MISSING_SKINS,
} from "@/lib/store/slices/sync-server";
import { AdvancedGroup } from "./advanced-group";
import { AdvancedRow } from "./advanced-row";
import { AdvancedSwitchRow } from "./advanced-switch-row";

const LAUNCH_MISSING_DESCRIPTION_ID =
  "select-squads-launch-missing-skins-description";

export const AdvancedDownloads = () => {
  const { t } = useTranslation();
  const downloadInBackground = usePersistedStore(
    (state) => state.downloadInBackground,
  );
  const setDownloadInBackground = usePersistedStore(
    (state) => state.setDownloadInBackground,
  );
  const launchMissingSkins = usePersistedStore(
    (state) => state.launchMissingSkins,
  );
  const setLaunchMissingSkins = usePersistedStore(
    (state) => state.setLaunchMissingSkins,
  );

  return (
    <AdvancedGroup
      id='squads-settings-downloads'
      title={t("squads.redesign.c.groups.downloads")}>
      <AdvancedSwitchRow
        checked={downloadInBackground}
        description={t("squads.redesign.c.downloadInBackground.description")}
        id='toggle-squads-download-in-background'
        onCheckedChange={setDownloadInBackground}
        title={t("squads.redesign.c.downloadInBackground.title")}
      />
      <AdvancedRow
        control={
          <Select
            onValueChange={(value) => {
              if (isLaunchMissingSkins(value)) setLaunchMissingSkins(value);
            }}
            value={launchMissingSkins}>
            <SelectTrigger
              aria-describedby={LAUNCH_MISSING_DESCRIPTION_ID}
              aria-label={t("squads.redesign.c.launchMissing.title")}
              className='h-8 w-[170px] gap-2 rounded-[6px] bg-background px-2.5 py-0 font-normal text-[13px] normal-case shadow-none [&>svg]:size-3 [&>svg]:text-muted-foreground [&>svg]:opacity-100'
              id='select-squads-launch-missing-skins'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LAUNCH_MISSING_SKINS.map((choice) => (
                <SelectItem key={choice} value={choice}>
                  {t(`squads.advanced.launchMissingOptions.${choice}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
        description={t("squads.redesign.c.launchMissing.description")}
        descriptionId={LAUNCH_MISSING_DESCRIPTION_ID}
        indented
        title={t("squads.redesign.c.launchMissing.title")}
      />
    </AdvancedGroup>
  );
};
