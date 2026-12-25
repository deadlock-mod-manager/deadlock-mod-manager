import { Button } from "@deadlock-mods/ui/components/button";
import { ArrowLeft, ChevronLeft, ChevronRight } from "@deadlock-mods/ui/icons";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { heroSkinsPath } from "@/lib/hero-skins-path";

const NAV = "h-7 gap-1.5 px-2 text-muted-foreground";

interface HeroPageHeaderProps {
  hero: string;
  previous: string;
  next: string;
  /** What the hero wears or is about to. */
  line: ReactNode;
  modeSwitch: ReactNode;
}

export const HeroPageHeader = ({
  hero,
  previous,
  next,
  line,
  modeSwitch,
}: HeroPageHeaderProps) => {
  const { t } = useTranslation();
  return (
    <header className='flex flex-col gap-2 pt-4'>
      <nav className='-mx-2 flex items-center justify-between'>
        <Button asChild className={NAV} size='sm' variant='ghost'>
          <Link to={heroSkinsPath()}>
            <ArrowLeft className='size-4' />
            {t("skins.allHeroes")}
          </Link>
        </Button>
        <div className='flex items-center gap-1'>
          <Button asChild className={NAV} size='sm' variant='ghost'>
            <Link replace title={previous} to={heroSkinsPath(previous)}>
              <ChevronLeft className='size-4' />
              {t("skins.previousHero")}
            </Link>
          </Button>
          <Button asChild className={NAV} size='sm' variant='ghost'>
            <Link replace title={next} to={heroSkinsPath(next)}>
              {t("skins.nextHero")}
              <ChevronRight className='size-4' />
            </Link>
          </Button>
        </div>
      </nav>
      <div className='flex flex-wrap items-center gap-x-4 gap-y-3'>
        <HeroIcon className='size-[60px] rounded-lg' hero={hero} />
        <div className='min-w-48 flex-1'>
          <h1 className='truncate font-bold font-heading text-2xl tracking-tight'>
            {hero}
          </h1>
          <div className='flex min-h-6 flex-wrap items-center gap-2 text-muted-foreground text-sm'>
            {line}
          </div>
        </div>
        {modeSwitch}
      </div>
    </header>
  );
};
