import { Button } from "@deadlock-mods/ui/components/button";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { MainRoster } from "@/lib/squads/main-priorities";
import { MainHeroRoster } from "./main-hero-roster";
import { MainHeroesPicker } from "./main-heroes-picker";

type FirstUseMainHeroesProps = {
  value: MainRoster;
  onChange: (roster: MainRoster) => void;
  steamId: string;
};

export const FirstUseMainHeroes = ({
  value,
  onChange,
  steamId,
}: FirstUseMainHeroesProps) => {
  const { t } = useTranslation();
  const [choosing, setChoosing] = useState(false);

  return (
    <fieldset className='space-y-2'>
      <legend className='mb-2 font-bold text-sm'>
        {t("squads.firstUse.mainsQuestion")}
      </legend>
      <p className='text-muted-foreground text-sm'>
        {t("squads.firstUse.mainsDescription")}
      </p>
      {choosing ? (
        <MainHeroesPicker
          onChange={onChange}
          scrollable
          steamId={steamId}
          value={value}
        />
      ) : (
        <div className='flex flex-wrap items-center gap-2'>
          <MainHeroRoster onChange={onChange} roster={value} />
          <Button onClick={() => setChoosing(true)} size='sm' variant='link'>
            {t("squads.firstUse.chooseOthers")}
          </Button>
        </div>
      )}
    </fieldset>
  );
};
