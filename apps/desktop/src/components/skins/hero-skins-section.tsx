import { Button } from "@deadlock-mods/ui/components/button";
import { PackagePlus, Plus, Shuffle } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import { HintAnchor } from "@/components/feature-hints/hint-anchor";
import { DefaultSkinCard } from "@/components/skins/default-skin-card";
import { HeroSectionHeader } from "@/components/skins/hero-section-header";
import { ShufflePoolBar } from "@/components/skins/shuffle-pool-bar";
import type { SkinPicker } from "@/components/wardrobe/use-skin-picker";
import { SkinPickerGrid } from "@/components/wardrobe/skin-picker-grid";
import { SkinCard } from "@/components/skins/skin-card";
import type { HeroModGroup } from "@/lib/mods/hero-mods";
import {
  canRandomizeMod,
  RANDOMIZER_MIN_POOL,
} from "@/lib/mods/skin-randomizer";
import { usePersistedStore } from "@/lib/store";
import type { LocalMod } from "@/types/mods";

interface HeroSkinsSectionProps {
  hero: string;
  picker: SkinPicker | null;
  showRandomizer: boolean;
  group: HeroModGroup<LocalMod>;
  disabled: boolean;
  /** The randomizer owns this hero, so which skin is on stays a surprise. */
  randomized: boolean;
  poolMode: boolean;
  /** Skins and the default look the next launch can land on. */
  poolSize: number;
  onPoolModeChange: (poolMode: boolean) => void;
  /** A skin to wear, or null for the default look. */
  onWear: (mod: LocalMod | null) => void;
  onRemove: (mod: LocalMod) => void;
  onDelete: (mod: LocalMod) => void;
  onBrowseSkins: () => void;
  onAssignMod: () => void;
}

export const HeroSkinsSection = ({
  hero,
  picker,
  showRandomizer,
  group,
  disabled,
  randomized,
  poolMode,
  poolSize,
  onPoolModeChange,
  onWear,
  onRemove,
  onDelete,
  onBrowseSkins,
  onAssignMod,
}: HeroSkinsSectionProps) => {
  const { t } = useTranslation();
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
  const setRandomizerSkins = usePersistedStore(
    (state) => state.setRandomizerSkins,
  );
  const setRandomizerDefaultHeroes = usePersistedStore(
    (state) => state.setRandomizerDefaultHeroes,
  );
  const markFeatureUsed = usePersistedStore((state) => state.markFeatureUsed);

  const { skins, activeSkins } = group;
  const defaultInPool = randomizerDefaultHeroes[hero] === true;
  const mode = poolMode ? "pool" : "wear";
  const showRandomizedHint = randomized && !(picker && !picker.concealRoll);

  const startPicking = () => {
    onPoolModeChange(true);
    markFeatureUsed("skin-randomizer");
  };

  const randomizeAction = (
    <HintAnchor
      eligible={!randomizerEnabled && skins.length >= RANDOMIZER_MIN_POOL}
      hintId='skin-randomizer'
      side='left'>
      <Button
        className='h-7 px-2.5 text-muted-foreground'
        icon={<Shuffle />}
        onClick={startPicking}
        size='sm'
        variant='ghost'>
        {t(
          randomized
            ? "skins.randomizer.editPool"
            : "skins.randomizer.randomize",
        )}
      </Button>
    </HintAnchor>
  );

  return (
    <section className='flex flex-col gap-3'>
      {poolMode ? (
        <ShufflePoolBar
          allSkinIds={skins.map((skin) => skin.remoteId)}
          hero={hero}
          onDone={() => onPoolModeChange(false)}
          poolSize={poolSize}
          selectableSkinIds={skins
            .filter(canRandomizeMod)
            .map((skin) => skin.remoteId)}
          total={skins.length + 1}
        />
      ) : (
        <HeroSectionHeader
          action={
            <div className='flex flex-wrap items-center gap-1'>
              <Button
                className='h-7 px-2.5 text-muted-foreground'
                disabled={disabled}
                icon={<Plus />}
                onClick={onBrowseSkins}
                size='sm'
                variant='ghost'>
                {t("skins.browseSkins")}
              </Button>
              <Button
                className='h-7 px-2.5 text-muted-foreground'
                disabled={disabled}
                icon={<PackagePlus />}
                onClick={onAssignMod}
                size='sm'
                variant='ghost'>
                {t("skins.assignMod")}
              </Button>
              {showRandomizer && randomizeAction}
            </div>
          }
          hint={t(
            showRandomizedHint
              ? "skins.randomizer.heroActive"
              : picker
                ? "wardrobe.liveHint"
                : multipleSkinsEnabled
                  ? "skins.skinsHintMultiple"
                  : "skins.skinsHint",
            { count: poolSize },
          )}
          title={t("skins.skinsSection")}
        />
      )}
      {picker && !poolMode ? (
        <SkinPickerGrid
          picker={picker}
          onRemove={onRemove}
          onDelete={onDelete}
        />
      ) : (
        <div className='skin-options grid'>
          <DefaultSkinCard
            canPool
            disabled={disabled}
            hero={hero}
            inPool={defaultInPool}
            isEquipped={!randomized && activeSkins.length === 0}
            mode={mode}
            onTogglePool={() =>
              setRandomizerDefaultHeroes([hero], !defaultInPool)
            }
            onWear={() => onWear(null)}
          />
          {skins.map((mod) => {
            const canPool = canRandomizeMod(mod);
            const inPool = canPool && randomizerSkins[mod.remoteId] === true;
            return (
              <SkinCard
                canPool={canPool}
                disabled={disabled}
                hero={hero}
                inPool={inPool}
                isEquipped={
                  !randomized &&
                  activeSkins.some((active) => active.remoteId === mod.remoteId)
                }
                key={mod.remoteId}
                mod={mod}
                mode={mode}
                onDelete={() => onDelete(mod)}
                onRemove={() => onRemove(mod)}
                onTakeOff={() => onWear(multipleSkinsEnabled ? mod : null)}
                onTogglePool={() => setRandomizerSkins([mod.remoteId], !inPool)}
                onWear={() => onWear(mod)}
              />
            );
          })}
        </div>
      )}
    </section>
  );
};
