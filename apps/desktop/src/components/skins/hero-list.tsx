import { Input } from "@deadlock-mods/ui/components/input";
import { Search } from "@deadlock-mods/ui/icons";
import { Fragment, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  type HeroListEntry,
  HeroListRow,
} from "@/components/skins/hero-list-row";

interface HeroListProps {
  /** Heroes with mods first, then the rest. */
  entries: HeroListEntry[];
  selectedHero: string | null;
  onSelect: (hero: string) => void;
}

export const HeroList = ({
  entries,
  selectedHero,
  onSelect,
}: HeroListProps) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");

  const visible = entries.filter((entry) =>
    entry.hero.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const firstUnmodded = visible.findIndex((entry) => entry.modCount === 0);

  return (
    <div className='skins-roster flex shrink-0 gap-2 rounded-xl border bg-card p-2'>
      <div className='relative flex shrink-0 items-center'>
        <Search className='pointer-events-none absolute left-2.5 size-4 text-muted-foreground' />
        <Input
          aria-label={t("skins.searchPlaceholder")}
          className='bg-background/50 pl-8'
          id='hero-skins-search'
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("skins.searchPlaceholder")}
          value={query}
        />
      </div>
      <div className='skins-roster-rows grid min-h-0 auto-rows-min grid-cols-[repeat(auto-fit,minmax(min(100%,180px),1fr))] gap-0.5 overflow-y-auto'>
        {visible.map((entry, index) => (
          <Fragment key={entry.hero}>
            {index === firstUnmodded && index > 0 && (
              <div className='col-span-full px-2.5 pt-3.5 pb-1.5 font-medium text-muted-foreground text-xs'>
                {t("skins.noModsGroup")}
              </div>
            )}
            <HeroListRow
              entry={entry}
              isSelected={entry.hero === selectedHero}
              onSelect={onSelect}
            />
          </Fragment>
        ))}
      </div>
    </div>
  );
};
