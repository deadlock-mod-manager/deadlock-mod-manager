import { useTranslation } from "react-i18next";
import { SettingToggleRow } from "@/components/settings/setting-row";
import { usePersistedStore } from "@/lib/store";

/** The Hero Skins panel's 3D preview. The Mod Foundry always shows its model. */
export const ModelPreviewToggle = ({
  compact = false,
}: {
  compact?: boolean;
}) => {
  const { t } = useTranslation();
  const enabled = usePersistedStore((state) => state.foundry3dPreviewEnabled);
  const setEnabled = usePersistedStore(
    (state) => state.setFoundry3dPreviewEnabled,
  );

  return (
    <SettingToggleRow
      checked={enabled}
      compact={compact}
      description={
        compact
          ? t(enabled ? "skins.preview.on" : "skins.preview.off")
          : t("settings.modelPreviewDescription")
      }
      id='toggle-setting-model-preview'
      onCheckedChange={setEnabled}
      title={t(compact ? "skins.preview.title" : "settings.modelPreview")}
    />
  );
};
