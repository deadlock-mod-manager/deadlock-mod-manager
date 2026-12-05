import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@deadlock-mods/ui/components/popover";
import { InfoIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";

export const MainHeroesInfo = () => {
  const { t } = useTranslation();

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          aria-label={t("squads.advanced.mainHeroesInfoLabel")}
          className='self-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
          title={t("squads.advanced.mainHeroesInfoLabel")}
          type='button'>
          <InfoIcon aria-hidden className='size-4' />
        </button>
      </PopoverTrigger>
      <PopoverContent align='start' className='w-72 text-sm'>
        {t("squads.advanced.mainHeroesInfo")}
      </PopoverContent>
    </Popover>
  );
};
