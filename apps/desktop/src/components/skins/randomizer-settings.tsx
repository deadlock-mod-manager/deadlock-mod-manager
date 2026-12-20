import { useTranslation } from "react-i18next";
import { SettingToggleRow } from "@/components/settings/setting-row";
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
        <div className='flex flex-col gap-4 border-l-2 pl-4'>
          <SettingToggleRow
            checked={
              shuffleableSkins.length > 0 &&
              shuffleableSkins.every((id) => poolSkins[id])
            }
            compact
            description={t("skins.randomizer.shuffleAllDescription")}
            id='skin-randomizer-all-skins'
            onCheckedChange={(checked) =>
              setRandomizerSkins(shuffleableSkins, checked)
            }
            title={t("skins.randomizer.selectAllHeroes")}
          />
          <SettingToggleRow
            checked={heroesWithSkins.every((hero) => defaultHeroes[hero])}
            compact
            description={t("skins.randomizer.includeDefaultDescription")}
            id='skin-randomizer-defaults'
            onCheckedChange={(checked) =>
              setRandomizerDefaultHeroes(heroesWithSkins, checked)
            }
            title={t("skins.randomizer.includeDefault")}
          />
        </div>
      )}
    </div>
  );
};
