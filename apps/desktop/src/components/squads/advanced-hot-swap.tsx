import { ArrowRightIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { nextMatchSkinsSupported } from "@/lib/next-match-skins";
import { HOT_SWAP_SETTINGS } from "@/lib/squads/hot-swap-toggle";
import { AdvancedGroup } from "./advanced-group";

export const AdvancedHotSwap = () => {
  const { t } = useTranslation();
  if (!nextMatchSkinsSupported()) return null;
  return (
    <AdvancedGroup
      id='squads-settings-experimental'
      title={t("squads.settings.groups.experimental")}>
      <Link
        className='flex items-center gap-2 py-2 font-semibold text-primary text-sm hover:underline'
        to={HOT_SWAP_SETTINGS}>
        {t("squads.settings.hotSwap.title")}
        <ArrowRightIcon aria-hidden className='size-4' />
      </Link>
      <p className='text-muted-foreground text-xs'>
        {t("squads.settings.hotSwap.sharedTiming")}
      </p>
    </AdvancedGroup>
  );
};
