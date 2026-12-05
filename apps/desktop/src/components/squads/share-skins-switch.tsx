import { Label } from "@deadlock-mods/ui/components/label";
import { Switch } from "@deadlock-mods/ui/components/switch";
import { useTranslation } from "react-i18next";
import { SwitchStatus } from "@/components/settings/setting-row";
import { usePersistedStore } from "@/lib/store";

const SWITCH_ID = "toggle-share-skins";
const DESCRIPTION_ID = "toggle-share-skins-description";

export const ShareSkinsSwitch = () => {
  const { t } = useTranslation();
  const shareSkins = usePersistedStore((state) => state.shareSkins);
  const setShareSkins = usePersistedStore((state) => state.setShareSkins);

  return (
    <div
      className='flex items-center gap-2 text-sm'
      title={t("squads.header.shareSkinsDescription")}>
      <Label className='font-semibold' htmlFor={SWITCH_ID}>
        {t("squads.header.shareSkins")}
      </Label>
      <Switch
        aria-describedby={DESCRIPTION_ID}
        aria-label={t("squads.header.shareSkins")}
        checked={shareSkins}
        id={SWITCH_ID}
        onCheckedChange={setShareSkins}
      />
      <SwitchStatus checked={shareSkins} htmlFor={SWITCH_ID} />
      <span className='sr-only' id={DESCRIPTION_ID}>
        {t("squads.header.shareSkinsDescription")}
      </span>
    </div>
  );
};
