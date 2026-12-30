import { Button } from "@deadlock-mods/ui/components/button";
import { Switch } from "@deadlock-mods/ui/components/switch";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { ShuffleThumbs } from "@/components/skins/shuffle-thumbs";
import { heroSkinsPath } from "@/lib/hero-skins-path";
import type { HeroModGroup } from "@/lib/mods/hero-mods";
import { withHeroesInShuffle } from "@/lib/mods/hero-shuffle";
import type { ShuffleSelection } from "@/lib/mods/hero-shuffle.types";
import { randomizerPool } from "@/lib/mods/skin-randomizer";
import type { LocalMod } from "@/types/mods";

interface ShuffleHeroRowProps {
  hero: string;
  group: HeroModGroup<LocalMod>;
  selection: ShuffleSelection;
  isOn: boolean;
  /** Has a skin that can shuffle. */
  canTurnOn: boolean;
  isVisible: (mod: LocalMod) => boolean;
  disabled: boolean;
  onToggle: (isOn: boolean) => void;
}

export const ShuffleHeroRow = ({
  hero,
  group,
  selection,
  isOn,
  canTurnOn,
  isVisible,
  disabled,
  onToggle,
}: ShuffleHeroRowProps) => {
  const { t } = useTranslation();
  const usable = isOn || canTurnOn;
  const pool = randomizerPool(
    hero,
    group,
    isOn
      ? selection
      : withHeroesInShuffle(
          new Map([[hero, group]]),
          selection,
          [hero],
          isVisible,
        ),
  ).filter((mod) => mod === null || isVisible(mod));

  return (
    <li className='flex h-14 min-w-0 items-center gap-3 rounded-lg bg-card pr-4 pl-3'>
      <HeroIcon className='size-9 rounded-md' hero={hero} />
      <span className='min-w-0 flex-1 truncate font-semibold text-sm'>
        {hero}
      </span>
      {usable && (
        <ShuffleThumbs
          active={isOn && selection.skinRandomizerEnabled}
          hero={hero}
          pool={pool}
        />
      )}
      <span className='flex min-w-11 shrink-0 justify-center'>
        {(isOn || !usable) && (
          <Button
            asChild
            className='h-8 px-2 text-muted-foreground'
            size='sm'
            variant='ghost'>
            <Link to={heroSkinsPath(hero)}>
              {t(usable ? "skins.shuffle.edit" : "skins.shuffle.setUp")}
            </Link>
          </Button>
        )}
      </span>
      <Switch
        aria-label={t("skins.shuffle.toggleHero", { hero })}
        checked={isOn}
        disabled={disabled || !usable}
        onCheckedChange={onToggle}
      />
    </li>
  );
};
