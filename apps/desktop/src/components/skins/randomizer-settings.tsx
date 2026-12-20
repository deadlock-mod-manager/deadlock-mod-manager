import { Button } from "@deadlock-mods/ui/components/button";
import { useTranslation } from "react-i18next";
import { SettingToggleRow } from "@/components/settings/setting-row";
import { useConfirm } from "@/components/providers/alert-dialog";
import { RandomizerHeroStrip } from "@/components/skins/randomizer-hero-strip";
import type { HeroModGroup } from "@/lib/mods/hero-mods";
import { canRandomizeMod } from "@/lib/mods/skin-randomizer";
import { usePersistedStore } from "@/lib/store";
import type { LocalMod } from "@/types/mods";

interface RandomizerSettingsProps {
  groups: ReadonlyMap<string, HeroModGroup<LocalMod>>;
  /** Heroes with enough in their pool to be rolled on launch. */
  randomizedHeroes: string[];
}

export const RandomizerSettings = ({
  groups,
  randomizedHeroes,
}: RandomizerSettingsProps) => {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const clearSelection = usePersistedStore(
    (state) => state.clearRandomizerSelection,
  );
  const enabled = usePersistedStore((state) => state.skinRandomizerEnabled);
  const setEnabled = usePersistedStore(
    (state) => state.setSkinRandomizerEnabled,
  );
  const markFeatureUsed = usePersistedStore((state) => state.markFeatureUsed);
  const poolSkins = usePersistedStore((state) => state.randomizerSkins);
  const defaultHeroes = usePersistedStore(
    (state) => state.randomizerDefaultHeroes,
  );
  const setRandomizerSkins = usePersistedStore(
    (state) => state.setRandomizerSkins,
  );
  const setRandomizerDefaultHeroes = usePersistedStore(
    (state) => state.setRandomizerDefaultHeroes,
  );

  const heroesWithSkins = [...groups]
    .filter(([, group]) => group.skins.length > 0)
    .map(([hero]) => hero);
  const shuffleableSkins = [...groups.values()].flatMap((group) =>
    group.skins.filter(canRandomizeMod).map((skin) => skin.remoteId),
  );
  const hasPicks =
    Object.keys(poolSkins).length > 0 || Object.keys(defaultHeroes).length > 0;

  return (
    <div className='flex flex-col gap-3'>
      <SettingToggleRow
        checked={enabled}
        compact
        description={
          enabled
            ? t("skins.randomizer.activeSummary", {
                count: randomizedHeroes.length,
              })
            : t("skins.randomizer.inactiveSummary")
        }
        id='skin-randomizer'
        notes={
          enabled &&
          randomizedHeroes.length > 0 && (
            <div className='pt-1'>
              <RandomizerHeroStrip heroes={randomizedHeroes} />
            </div>
          )
        }
        onCheckedChange={(checked) => {
          setEnabled(checked);
          if (checked) markFeatureUsed("skin-randomizer");
        }}
        title={t("skins.randomizer.title")}
      />
      {enabled && heroesWithSkins.length > 0 && (
        <div className='flex flex-col gap-2 border-primary/20 border-l pl-3'>
          <div className='space-y-1'>
            <p className='font-semibold text-sm'>
              {t("skins.randomizer.bulkTitle")}
            </p>
            <p className='text-[13px] leading-5 text-muted-foreground'>
              {t("skins.randomizer.bulkDescription")}
            </p>
          </div>
          <div className='flex flex-wrap gap-2'>
            <Button
              disabled={shuffleableSkins.every((id) => poolSkins[id])}
              id='skin-randomizer-add-skins'
              onClick={() => setRandomizerSkins(shuffleableSkins, true)}
              size='sm'
              variant='outline'>
              {t("skins.randomizer.addAllSkins")}
            </Button>
            <Button
              disabled={heroesWithSkins.every((hero) => defaultHeroes[hero])}
              id='skin-randomizer-add-defaults'
              onClick={() => setRandomizerDefaultHeroes(heroesWithSkins, true)}
              size='sm'
              variant='outline'>
              {t("skins.randomizer.addDefaultSkins")}
            </Button>
            <Button
              className='text-destructive hover:text-destructive'
              disabled={!hasPicks}
              id='skin-randomizer-clear'
              onClick={async () => {
                const confirmed = await confirm({
                  title: t("skins.randomizer.clearPoolsTitle"),
                  body: t("skins.randomizer.clearPoolsDescription"),
                  tone: "destructive",
                  actionButton: t("skins.randomizer.clearPoolsAction"),
                  cancelButton: t("common.cancel"),
                });
                if (confirmed) clearSelection();
              }}
              size='sm'
              variant='ghost'>
              {t("skins.randomizer.clearAll")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
