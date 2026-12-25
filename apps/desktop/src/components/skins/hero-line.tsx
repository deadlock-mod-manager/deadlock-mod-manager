import { Button } from "@deadlock-mods/ui/components/button";
import { useTranslation } from "react-i18next";
import type { SkinPicker } from "@/components/wardrobe/use-skin-picker";
import type { HeroModGroup } from "@/lib/mods/hero-mods";
import { RANDOMIZER_MIN_POOL } from "@/lib/mods/skin-randomizer";
import { usePersistedStore } from "@/lib/store";
import type { LocalMod } from "@/types/mods";

interface HeroLineProps {
  hero: string;
  group: HeroModGroup<LocalMod>;
  /** Null outside Shuffle. */
  shuffle: { count: number; paused: boolean } | null;
  picker: SkinPicker | null;
  isVisible: (mod: LocalMod) => boolean;
}

/** One sentence on what the hero wears, or will wear. */
export const HeroLine = ({
  hero,
  group,
  shuffle,
  picker,
  isVisible,
}: HeroLineProps) => {
  const { t } = useTranslation();
  const saved = usePersistedStore(
    (state) => state.ownSkins[state.activeProfileId]?.[hero],
  );
  const nameOf = (mod: LocalMod) =>
    isVisible(mod) ? mod.name : t("wardrobe.hiddenSkin");
  // Until Shuffle first rolls the hero, what is on is still the user's own.
  const own = saved
    ? group.skins.filter((mod) => saved.includes(mod.remoteId))
    : group.activeSkins;
  const ownName = own.map(nameOf).join(", ") || t("skins.default");

  if (shuffle) {
    const missing = RANDOMIZER_MIN_POOL - shuffle.count;
    return (
      <span>
        {shuffle.paused
          ? t("skins.line.paused", { skin: ownName })
          : missing > 0
            ? t("skins.line.untilMore", { skin: ownName, count: missing })
            : t("skins.line.random")}
      </span>
    );
  }
  if (picker?.pendingName) {
    return (
      <>
        <span>
          {t(`skins.line.${picker.timing}`, { skin: picker.pendingName })}
        </span>
        {picker.undo && (
          <Button
            className='h-6 px-2 text-primary text-xs'
            disabled={picker.busy}
            onClick={picker.undo}
            size='sm'
            variant='secondary'>
            {t("wardrobe.undo")}
          </Button>
        )}
      </>
    );
  }
  if (picker) {
    return <span>{t("skins.line.wearing", { skin: picker.wornName })}</span>;
  }
  const [only, ...others] = group.activeSkins;
  return (
    <span>
      {!only
        ? t("skins.line.wearingDefault")
        : others.length > 0
          ? t("skins.line.several", { count: group.activeSkins.length })
          : t("skins.line.wearing", { skin: nameOf(only) })}
    </span>
  );
};
