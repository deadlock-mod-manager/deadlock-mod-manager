import { Button } from "@deadlock-mods/ui/components/button";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingRow } from "@/components/settings/setting-row";
import { usePersistedStore } from "@/lib/store";
import { EditMainHeroesDialog } from "./edit-main-heroes-dialog";
import { MainHeroRoster } from "./main-hero-roster";

export const AdvancedMainHeroes = ({ steamId }: { steamId: string | null }) => {
  const { t } = useTranslation();
  const mainHeroes = usePersistedStore((state) => state.mainHeroes);
  const mainPriorities = usePersistedStore((state) => state.mainPriorities);
  const setMainHeroes = usePersistedStore((state) => state.setMainHeroes);
  const [editOpen, setEditOpen] = useState(false);

  return (
    <div className='flex flex-col gap-3'>
      <SettingRow
        description={
          mainHeroes.length === 0
            ? t("squads.advanced.mainHeroesNone")
            : t("squads.advanced.mainHeroesSummary")
        }
        title={t("squads.advanced.mainHeroes")}>
        <Button
          id='squads-edit-main-heroes'
          onClick={() => setEditOpen(true)}
          size='sm'
          variant='outline'>
          {t("squads.member.editHeroes")}
        </Button>
      </SettingRow>
      {mainHeroes.length > 0 && (
        <MainHeroRoster
          onChange={(roster) => setMainHeroes(roster.heroes, roster.priorities)}
          roster={{ heroes: mainHeroes, priorities: mainPriorities }}
        />
      )}
      <EditMainHeroesDialog
        onOpenChange={setEditOpen}
        open={editOpen}
        steamId={steamId}
      />
    </div>
  );
};
