import { LockSimpleIcon, UsersThreeIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { SquadsIntroPortrait } from "./squads-intro-portrait";

const HEROES = [
  { hero: "Lady Geist", shared: true },
  { hero: "Haze", shared: true },
  { hero: "Infernus", shared: true },
  { hero: "Paige", shared: false },
  { hero: "Abrams", shared: false },
] as const;

export const SquadsIntroMainsVisual = () => {
  const { t } = useTranslation();

  return (
    <div className='flex items-end gap-2'>
      {HEROES.map(({ hero, shared }) => {
        const Icon = shared ? UsersThreeIcon : LockSimpleIcon;
        return (
          <div className='flex flex-col items-center gap-1.5' key={hero}>
            <SquadsIntroPortrait
              className='h-[68px] w-[50px]'
              hero={hero}
              highlighted={shared}
            />
            <span
              className={cn(
                "flex items-center gap-1 font-semibold text-[11px] leading-[13px]",
                shared ? "text-primary" : "text-muted-foreground",
              )}>
              <Icon className='size-[11px]' />
              {t(
                shared
                  ? "squads.redesign.a.intro.steps.shared"
                  : "squads.redesign.a.intro.steps.private",
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
};
