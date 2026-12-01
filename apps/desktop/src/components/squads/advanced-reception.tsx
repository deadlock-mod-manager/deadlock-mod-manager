import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@deadlock-mods/ui/components/select";
import { useTranslation } from "react-i18next";
import {
  SettingRow,
  SettingToggleRow,
} from "@/components/settings/setting-row";
import { usePersistedStore } from "@/lib/store";
import {
  isLaunchMissingSkins,
  isReceptionMode,
  LAUNCH_MISSING_SKINS,
  RECEPTION_MODES,
} from "@/lib/store/slices/sync-server";
import { AdvancedHotSwap } from "./advanced-hot-swap";

export const AdvancedReception = () => {
  const { t } = useTranslation();
  const receptionDefault = usePersistedStore((state) => state.receptionDefault);
  const setReceptionDefault = usePersistedStore(
    (state) => state.setReceptionDefault,
  );
  const onlyWhenOnline = usePersistedStore((state) => state.onlyWhenOnline);
  const setOnlyWhenOnline = usePersistedStore(
    (state) => state.setOnlyWhenOnline,
  );
  const allowNsfw = usePersistedStore((state) => state.allowNsfwFromSquads);
  const setAllowNsfw = usePersistedStore(
    (state) => state.setAllowNsfwFromSquads,
  );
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
    <>
      <SettingRow title={t("squads.advanced.receptionDefault")}>
        <Select
          onValueChange={(value) => {
            if (isReceptionMode(value)) setReceptionDefault(value);
          }}
          value={receptionDefault ?? ""}>
          <SelectTrigger
            aria-label={t("squads.advanced.receptionDefault")}
            className='h-8 w-auto min-w-52 gap-2 normal-case'
            id='select-squads-reception-default'>
            <SelectValue placeholder={t("squads.advanced.notChosen")} />
          </SelectTrigger>
          <SelectContent>
            {RECEPTION_MODES.map((mode) => (
              <SelectItem key={mode} value={mode}>
                {t(`squads.member.receptionModes.${mode}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingRow>
      <SettingToggleRow
        checked={onlyWhenOnline}
        description={t("squads.advanced.onlyWhenOnlineDescription")}
        id='toggle-squads-only-when-online'
        onCheckedChange={setOnlyWhenOnline}
        title={t("squads.advanced.onlyWhenOnline")}
      />
      <SettingToggleRow
        checked={allowNsfw}
        description={t("settings.allowNsfwFromSquadsDescription")}
        id='toggle-allow-nsfw-from-squads'
        onCheckedChange={setAllowNsfw}
        title={t("settings.allowNsfwFromSquads")}
      />
      <SettingToggleRow
        checked={downloadInBackground}
        description={t("squads.advanced.downloadInBackgroundDescription")}
        id='toggle-squads-download-in-background'
        onCheckedChange={setDownloadInBackground}
        title={t("squads.advanced.downloadInBackground")}
      />
      <AdvancedHotSwap />
      <SettingRow title={t("squads.advanced.launchMissingSkins")}>
        <Select
          onValueChange={(value) => {
            if (isLaunchMissingSkins(value)) setLaunchMissingSkins(value);
          }}
          value={launchMissingSkins}>
          <SelectTrigger
            aria-label={t("squads.advanced.launchMissingSkins")}
            className='h-8 w-auto min-w-52 gap-2 normal-case'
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
      </SettingRow>
    </>
  );
};
