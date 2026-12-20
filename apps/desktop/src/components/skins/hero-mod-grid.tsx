import type { SkinPicker } from "@/components/wardrobe/use-skin-picker";
import { SkinPickSummary } from "@/components/wardrobe/skin-pick-summary";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { HeroDetailHeader } from "@/components/skins/hero-detail-header";
import { HeroSkinsEmpty } from "@/components/skins/hero-skins-empty";
import type { HeroListEntry } from "@/components/skins/types";
import { HeroSkinsSection } from "@/components/skins/hero-skins-section";
import { HeroSoundsSection } from "@/components/skins/hero-sounds-section";
import { SkinConflictNotice } from "@/components/skins/skin-conflict-notice";
import type { HeroModGroup, HeroModKind } from "@/lib/mods/hero-mods";
import { isRandomizedPool, randomizerPool } from "@/lib/mods/skin-randomizer";
import { usePersistedStore } from "@/lib/store";
import type { LocalMod } from "@/types/mods";

interface HeroModGridProps {
  entry: HeroListEntry;
  picker: SkinPicker | null;
  showRandomizer: boolean;
  group: HeroModGroup<LocalMod>;
  disabled: boolean;
  onSelect: (mod: LocalMod | null, kind: HeroModKind) => void;
  onBrowseSkins: () => void;
  onAssignMod: () => void;
  onRemove: (mod: LocalMod) => void;
  onDelete: (mod: LocalMod) => void;
}

/**
 * Everything one hero can wear. Mount it per hero (keyed by hero) so picking
 * a shuffle pool ends when the user moves on to another hero.
 */
export const HeroModGrid = ({
  entry,
  picker,
  showRandomizer,
  group,
  disabled,
  onSelect,
  onBrowseSkins,
  onAssignMod,
  onRemove,
  onDelete,
}: HeroModGridProps) => {
  const { t } = useTranslation();
  const { hero } = entry;
  const [poolMode, setPoolMode] = useState(false);
  const randomizerEnabled = usePersistedStore(
    (state) => state.skinRandomizerEnabled,
  );
  const multipleSkinsEnabled = usePersistedStore(
    (state) => state.multipleSkinsEnabled,
  );
  const randomizerSkins = usePersistedStore((state) => state.randomizerSkins);
  const randomizerDefaultHeroes = usePersistedStore(
    (state) => state.randomizerDefaultHeroes,
  );

  const { skins, sounds, extras, activeSkins } = group;
  const pool = randomizerPool(hero, group, {
    skins: randomizerSkins,
    defaultHeroes: randomizerDefaultHeroes,
  });
  // Which skin the last launch rolled is meant to be found in game, so the
  // page stops pointing at it while the randomizer owns this hero.
  const randomized =
    showRandomizer && randomizerEnabled && isRandomizedPool(pool);
  // Several skins at once is only a conflict while the user expects one.
  const conflicted =
    !randomized && !multipleSkinsEnabled && activeSkins.length > 1;
  const activeIds = new Set(
    [...group.activeSounds, ...group.activeExtras].map((mod) => mod.remoteId),
  );

  return (
    <div className='skins-collection flex min-w-0 flex-col gap-4 overflow-y-auto rounded-xl border bg-background/90 p-4 *:shrink-0'>
      <HeroDetailHeader entry={entry} />
      {picker && !picker.concealRoll && (
        <div className='rounded-lg border bg-card px-3 py-2'>
          <SkinPickSummary inline picker={picker} />
        </div>
      )}
      {conflicted && !picker && (
        <SkinConflictNotice count={activeSkins.length} hero={hero} />
      )}
      {skins.length > 0 || picker?.hasSkins ? (
        <HeroSkinsSection
          picker={picker}
          showRandomizer={showRandomizer}
          disabled={disabled}
          group={group}
          hero={hero}
          onAssignMod={onAssignMod}
          onBrowseSkins={onBrowseSkins}
          onDelete={onDelete}
          onPoolModeChange={setPoolMode}
          onRemove={onRemove}
          onWear={(mod) => onSelect(mod, "skin")}
          poolMode={poolMode}
          poolSize={pool.length}
          randomized={randomized}
        />
      ) : (
        <HeroSkinsEmpty
          disabled={disabled}
          hero={hero}
          onAssignMod={onAssignMod}
          onBrowseSkins={onBrowseSkins}
        />
      )}
      {sounds.length > 0 && (
        <HeroSoundsSection
          activeIds={activeIds}
          disabled={disabled}
          hero={hero}
          hint={t("skins.soundsHint")}
          mods={sounds}
          onDelete={onDelete}
          onRemove={onRemove}
          onToggle={(mod) => onSelect(mod, "sound")}
          title={t("skins.sounds")}
        />
      )}
      {extras.length > 0 && (
        <HeroSoundsSection
          activeIds={activeIds}
          disabled={disabled}
          hero={hero}
          hint={t("skins.extrasHint")}
          mods={extras}
          onDelete={onDelete}
          onRemove={onRemove}
          onToggle={(mod) => onSelect(mod, "extra")}
          title={t("skins.extras")}
        />
      )}
    </div>
  );
};
