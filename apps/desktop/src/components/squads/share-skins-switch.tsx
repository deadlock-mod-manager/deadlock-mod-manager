import { Label } from "@deadlock-mods/ui/components/label";
import { Switch } from "@deadlock-mods/ui/components/switch";
import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";

const SWITCH_ID = "toggle-share-skins";
const DESCRIPTION_ID = "toggle-share-skins-description";

export const ShareSkinsSwitch = () => {
  const { t } = useTranslation();
  const shareSkins = usePersistedStore((state) => state.shareSkins);
  const setShareSkins = usePersistedStore((state) => state.setShareSkins);

  return (
    <div
      className='flex h-[34px] items-center gap-2.5 rounded-lg bg-card px-3'
      title={t("squads.header.shareSkinsDescription")}>
      <Label className='font-semibold text-[13px]' htmlFor={SWITCH_ID}>
        {t("squads.member.shareMySkins")}
      </Label>
      <Switch
        aria-describedby={DESCRIPTION_ID}
        checked={shareSkins}
        id={SWITCH_ID}
        onCheckedChange={setShareSkins}
      />
      <span className='sr-only' id={DESCRIPTION_ID}>
        {t("squads.header.shareSkinsDescription")}
      </span>
    </div>
  );
};
