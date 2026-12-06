import { MAX_MAIN_HEROES } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import {
  CaretDownIcon,
  CheckIcon,
  InfoIcon,
  SwordIcon,
} from "@phosphor-icons/react";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { heroesByTier, type MainRoster } from "@/lib/squads/main-priorities";
import { usePersistedStore } from "@/lib/store";
import { useWardrobeDialog } from "@/lib/wardrobe-dialog";
import { MainHeroSharedCard } from "./main-hero-shared-card";
import { MainHeroesAddCard } from "./main-heroes-add-card";
import { MainHeroesPrivateHeroes } from "./main-heroes-private-heroes";
import { MainHeroesSuggestButton } from "./main-heroes-suggest-button";
import { MainHeroesTierLegend } from "./main-heroes-tier-legend";
import { useMainHeroesWornSkins } from "./use-main-heroes-worn-skins";

type EditMainHeroesDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  steamId: string | null;
};

export const EditMainHeroesDialog = ({
  open,
  onOpenChange,
  steamId,
}: EditMainHeroesDialogProps) => {
  const { t } = useTranslation();
  const mainHeroes = usePersistedStore((state) => state.mainHeroes);
  const mainPriorities = usePersistedStore((state) => state.mainPriorities);
  const setMainHeroes = usePersistedStore((state) => state.setMainHeroes);
  const showWardrobe = useWardrobeDialog((state) => state.show);
  const wornSkins = useMainHeroesWornSkins();
  const [othersExpanded, setOthersExpanded] = useState(false);
  const othersRef = useRef<HTMLUListElement>(null);
  const roster: MainRoster = useMemo(
    () => ({ heroes: mainHeroes, priorities: mainPriorities }),
    [mainHeroes, mainPriorities],
  );
  const onChange = (next: MainRoster) =>
    setMainHeroes(next.heroes, next.priorities);
  const full = roster.heroes.length >= MAX_MAIN_HEROES;

  const changeInWardrobe = (hero: string) => {
    onOpenChange(false);
    showWardrobe(undefined, hero);
  };
  const focusOthers = () => {
    setOthersExpanded(true);
    othersRef.current?.querySelector("button")?.focus();
  };

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className='flex max-h-[90vh] w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-[1040px] sm:rounded-2xl [&>button:last-child]:top-[37px] [&>button:last-child]:right-7 [&>button:last-child>svg]:size-[18px]'>
        <header className='flex items-center gap-4 border-b py-[22px] pr-16 pl-7'>
          <div className='flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-primary/[0.08] text-primary'>
            <SwordIcon aria-hidden className='size-5' />
          </div>
          <div className='flex min-w-0 flex-1 flex-col gap-1'>
            <DialogTitle className='font-bold text-xl leading-[26px]'>
              {t("squads.redesign.heroes.mains.title")}
            </DialogTitle>
            <DialogDescription className='text-[13px] leading-[17px]'>
              {roster.heroes.length === 0
                ? t("squads.redesign.heroes.mains.subtitleEmpty")
                : t("squads.redesign.heroes.mains.subtitle")}
            </DialogDescription>
          </div>
          <MainHeroesSuggestButton
            onChange={onChange}
            steamId={steamId}
            value={roster}
          />
        </header>
        <div className='flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-7 py-[22px]'>
          <section
            aria-labelledby='main-heroes-shared-title'
            className='flex flex-col gap-6'>
            <div className='flex flex-wrap items-center gap-2'>
              <h3
                className='flex items-center gap-2 font-bold text-[#A39C90] text-[11px] leading-[14px]'
                id='main-heroes-shared-title'>
                <span className='uppercase tracking-[1px]'>
                  {t("squads.redesign.heroes.mains.shared")}
                </span>
                <span aria-live='polite' className='font-mono'>
                  {t("squads.redesign.heroes.mains.count", {
                    picked: roster.heroes.length,
                    max: MAX_MAIN_HEROES,
                  })}
                </span>
              </h3>
              {roster.heroes.length > 0 && (
                <p className='ml-auto flex items-center gap-1.5 text-muted-foreground text-xs leading-4'>
                  <CaretDownIcon aria-hidden className='size-3.5' />
                  {t("squads.redesign.heroes.mains.hint")}
                </p>
              )}
            </div>
            <MainHeroesTierLegend />
            {roster.heroes.length === 0 && (
              <p className='text-muted-foreground text-sm'>
                {t("squads.advanced.mainHeroesNone")}
              </p>
            )}
            <ul
              aria-label={t("squads.redesign.heroes.mains.shared")}
              className='flex flex-wrap gap-4'>
              {heroesByTier(roster.heroes, roster.priorities).map((hero) => (
                <MainHeroSharedCard
                  hero={hero}
                  key={hero}
                  onChange={onChange}
                  onChangeSkin={changeInWardrobe}
                  roster={roster}
                  skin={wornSkins.get(hero) ?? null}
                />
              ))}
              {!full && <MainHeroesAddCard onAdd={focusOthers} />}
            </ul>
          </section>
          <MainHeroesPrivateHeroes
            expanded={othersExpanded}
            listRef={othersRef}
            onChange={onChange}
            onExpandedChange={setOthersExpanded}
            roster={roster}
          />
        </div>
        <footer className='flex items-center gap-2.5 border-t px-7 py-4'>
          <InfoIcon
            aria-hidden
            className='size-3.5 shrink-0 text-muted-foreground'
          />
          <p className='flex-1 text-muted-foreground text-xs leading-4'>
            {t("squads.redesign.heroes.mains.footer")}
          </p>
          <Button
            className='h-[34px] px-3.5 leading-[18px]'
            icon={<CheckIcon />}
            onClick={() => onOpenChange(false)}>
            {t("squads.advanced.mainHeroesDone")}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
};
