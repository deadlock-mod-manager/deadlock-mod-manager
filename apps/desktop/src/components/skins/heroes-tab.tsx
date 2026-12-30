import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { HeroTile } from "@/components/skins/hero-tile";
import type { HeroListEntry } from "@/components/skins/types";
import { heroSkinsPath } from "@/lib/hero-skins-path";

export const HeroesTab = ({ entries }: { entries: HeroListEntry[] }) => {
  const { t } = useTranslation();
  const withMods = entries.filter(
    (entry) => entry.modCount > 0 || entry.shuffle,
  );
  const withoutMods = entries.filter(
    (entry) => entry.modCount === 0 && !entry.shuffle,
  );

  return (
    <div className='flex flex-col gap-8'>
      {withMods.length > 0 && (
        <div className='grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3'>
          {withMods.map((entry) => (
            <HeroTile entry={entry} key={entry.hero} />
          ))}
        </div>
      )}
      {withoutMods.length > 0 && (
        <section>
          <h2 className='font-medium text-muted-foreground text-sm'>
            {t("skins.noModsGroup")}
          </h2>
          <div className='mt-2 flex flex-wrap gap-3'>
            {withoutMods.map(({ hero }) => (
              <Tooltip key={hero}>
                <TooltipTrigger asChild>
                  <Link
                    aria-label={hero}
                    className='rounded-lg opacity-40 grayscale transition-[opacity,filter] hover:opacity-100 hover:grayscale-0 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-foreground focus-visible:grayscale-0'
                    to={heroSkinsPath(hero)}>
                    <HeroIcon className='size-11 rounded-lg' hero={hero} />
                  </Link>
                </TooltipTrigger>
                <TooltipContent>{hero}</TooltipContent>
              </Tooltip>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
