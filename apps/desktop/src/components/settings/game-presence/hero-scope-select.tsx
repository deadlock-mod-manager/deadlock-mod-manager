import type { PresenceSetup } from "@deadlock-mods/deadlock-discord-presence";
import { Label } from "@deadlock-mods/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@deadlock-mods/ui/components/select";
import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { usePresenceHeroes } from "@/hooks/use-presence-heroes";

const ALL_HEROES_VALUE = "__all__";

interface HeroScopeSelectProps {
  setup: PresenceSetup;
  selected: string | null;
  disabled: boolean;
  onSelect: (codename: string | null) => void;
}

export const HeroScopeSelect = ({
  setup,
  selected,
  disabled,
  onSelect,
}: HeroScopeSelectProps) => {
  const { t } = useTranslation();
  const { data: heroes = [] } = usePresenceHeroes();

  return (
    <div className='flex items-center gap-2.5'>
      <Label className='text-xs' htmlFor='game-presence-hero'>
        {t("gamePresence.heroOverrides.scopeLabel")}
      </Label>
      <Select
        disabled={disabled}
        onValueChange={(value) =>
          onSelect(value === ALL_HEROES_VALUE ? null : value)
        }
        value={selected ?? ALL_HEROES_VALUE}>
        <SelectTrigger
          className='h-8 w-56 bg-background/70'
          id='game-presence-hero'>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_HEROES_VALUE}>
            {t("gamePresence.heroOverrides.globalTemplates")}
          </SelectItem>
          {heroes.map((hero) => (
            <SelectItem key={hero.codename} value={hero.codename}>
              <span className='flex items-center gap-1.5'>
                <HeroIcon hero={hero.name} />
                {hero.name}
                {setup.heroOverrides[hero.codename] && (
                  <span className='size-1.5 rounded-full bg-primary' />
                )}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
};
