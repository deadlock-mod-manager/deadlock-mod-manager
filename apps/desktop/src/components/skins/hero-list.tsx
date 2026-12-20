import { Input } from "@deadlock-mods/ui/components/input";
import { Kbd } from "@deadlock-mods/ui/components/kbd";
import { Search } from "@deadlock-mods/ui/icons";
import { Fragment, type KeyboardEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { HeroTile } from "@/components/skins/hero-tile";
import type { HeroListEntry } from "@/components/skins/types";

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

  const needle = query.trim().toLowerCase();
  const visible = entries.filter((entry) =>
    entry.hero.toLowerCase().includes(needle),
  );
  const firstUnmodded = visible.findIndex((entry) => entry.modCount === 0);
  const firstMatch = needle ? visible[0]?.hero : undefined;

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && firstMatch) {
      onSelect(firstMatch);
      setQuery("");
    } else if (event.key === "Escape") {
      setQuery("");
    }
  };

  return (
    <div className='skins-roster flex shrink-0 gap-1 rounded-xl border bg-card p-1'>
      <div className='relative m-1 flex shrink-0 items-center'>
        <Search className='pointer-events-none absolute left-2.5 size-4 text-muted-foreground' />
        <Input
          aria-label={t("skins.searchPlaceholder")}
          className='bg-background/50 pr-14 pl-8'
          id='hero-skins-search'
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={t("skins.searchPlaceholder")}
          value={query}
        />
        {firstMatch && <Kbd className='absolute right-2'>Enter</Kbd>}
      </div>
      <div className='skins-roster-rows grid min-h-0 auto-rows-min gap-1.5 overflow-y-auto p-1'>
        {visible.map((entry, index) => (
          <Fragment key={entry.hero}>
            {index === firstUnmodded && index > 0 && (
              <div className='col-span-full pt-2 font-medium text-muted-foreground text-xs'>
                {t("skins.noModsGroup")}
              </div>
            )}
            <HeroTile
              entry={entry}
              isSelected={entry.hero === selectedHero}
              onSelect={onSelect}
              opensOnEnter={entry.hero === firstMatch}
            />
          </Fragment>
        ))}
        {visible.length === 0 && (
          <p className='col-span-full text-muted-foreground text-xs'>
            {t("skins.noHeroMatch", { query: query.trim() })}
          </p>
        )}
      </div>
    </div>
  );
};
