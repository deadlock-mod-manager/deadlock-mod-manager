import { Input } from "@deadlock-mods/ui/components/input";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@deadlock-mods/ui/components/tabs";
import { Search, Shirt, Shuffle } from "@deadlock-mods/ui/icons";
import { type KeyboardEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { HintAnchor } from "@/components/feature-hints/hint-anchor";
import PageHeading from "@/components/shared/page-heading";
import { HeroesTab } from "@/components/skins/heroes-tab";
import { OnOffChip } from "@/components/skins/on-off-chip";
import { ShuffleTab } from "@/components/skins/shuffle-tab";
import { SwapSettingsButton } from "@/components/skins/swap-settings-button";
import type { HeroLibrary } from "@/components/skins/types";
import type { useShuffle } from "@/components/skins/use-shuffle";
import { HERO_SKINS_SEARCH_ID } from "@/lib/constants";
import { heroSkinsPath } from "@/lib/hero-skins-path";
import { canShuffleHero } from "@/lib/mods/hero-shuffle";
import { RANDOMIZER_MIN_POOL } from "@/lib/mods/skin-randomizer";
import { nextMatchSkinsSupported } from "@/lib/next-match-skins";
import { usePersistedStore } from "@/lib/store";

const TAB =
  "h-10 gap-2 rounded-none border-transparent border-b-2 px-0.5 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none";

interface HeroSkinsHomeProps {
  tab: "heroes" | "shuffle";
  library: HeroLibrary;
  shuffle: ReturnType<typeof useShuffle>;
  /** A hero's mods are being changed. */
  busy: boolean;
}

export const HeroSkinsHome = ({
  tab,
  library,
  shuffle,
  busy,
}: HeroSkinsHomeProps) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { state: locationState } = useLocation();
  const [query, setQuery] = useState("");
  const markFeatureUsed = usePersistedStore((state) => state.markFeatureUsed);

  const needle = query.trim().toLowerCase();
  const matches = library.entries.filter(({ hero }) =>
    hero.toLowerCase().includes(needle),
  );
  const inShuffle = library.entries.filter((entry) => entry.shuffle);
  const paused = inShuffle.some((entry) => entry.shuffle?.paused);
  const rolling = inShuffle.filter(
    ({ shuffle: pool }) => pool && pool.count >= RANDOMIZER_MIN_POOL,
  ).length;
  const groups = [...library.groups.values()];
  const noMatch = needle && matches.length === 0 && (
    <p className='text-muted-foreground text-sm'>
      {t("skins.noHeroMatch", { query: query.trim() })}
    </p>
  );

  const handleSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    const [first] = matches;
    if (event.key === "Escape") setQuery("");
    else if (event.key === "Enter" && needle && first)
      navigate(heroSkinsPath(first.hero));
  };

  return (
    <>
      <div className='flex flex-wrap items-center justify-between gap-3 pt-5'>
        <PageHeading>{t("skins.title")}</PageHeading>
        {nextMatchSkinsSupported() && (
          <SwapSettingsButton
            hasSkins={groups.some((group) => group.skins.length > 0)}
          />
        )}
      </div>
      <Tabs
        onValueChange={(value) => {
          const next = value === "shuffle";
          if (next) markFeatureUsed("skin-randomizer");
          navigate(next ? "/skins?tab=shuffle" : "/skins", { replace: true });
        }}
        value={tab}>
        <div className='mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b'>
          <TabsList className='-mb-px h-10 gap-6 rounded-none bg-transparent p-0'>
            <TabsTrigger className={TAB} value='heroes'>
              <Shirt className='size-4' />
              {t("skins.tabs.heroes")}
            </TabsTrigger>
            <HintAnchor
              eligible={inShuffle.length === 0 && groups.some(canShuffleHero)}
              hintId='skin-randomizer'>
              <TabsTrigger className={TAB} value='shuffle'>
                <Shuffle className='size-4' />
                {t("skins.tabs.shuffle")}
                <OnOffChip on={inShuffle.length > 0 && !paused}>
                  {inShuffle.length === 0
                    ? t("skins.off")
                    : paused
                      ? t("skins.tabs.paused")
                      : t("skins.tabs.heroCount", { count: rolling })}
                </OnOffChip>
              </TabsTrigger>
            </HintAnchor>
          </TabsList>
          <div className='relative mb-1.5 flex w-60 items-center'>
            <Search className='pointer-events-none absolute left-2.5 size-4 text-muted-foreground' />
            <Input
              aria-label={t("skins.searchPlaceholder")}
              autoFocus={locationState?.focusSearch === true}
              className='h-8 pl-8'
              id={HERO_SKINS_SEARCH_ID}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleSearchKey}
              placeholder={t("skins.searchPlaceholder")}
              value={query}
            />
          </div>
        </div>
        <TabsContent className='mt-0 pt-5' value='heroes'>
          {noMatch || <HeroesTab entries={matches} />}
        </TabsContent>
        <TabsContent className='mt-0 pt-5' value='shuffle'>
          <ShuffleTab
            busy={busy}
            library={library}
            noMatch={noMatch}
            shuffle={shuffle}
            visibleHeroes={matches.map((entry) => entry.hero)}
          />
        </TabsContent>
      </Tabs>
    </>
  );
};
