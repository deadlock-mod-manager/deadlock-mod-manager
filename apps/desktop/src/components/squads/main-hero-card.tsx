import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { MAX_MAIN_HEROES } from "@deadlock-mods/shared";
import { useTranslation } from "react-i18next";
import { heroTier, type MainRoster } from "@/lib/squads/main-priorities";
import { cn } from "@/lib/utils";
import { HeroPortrait } from "./hero-portrait";
import { MainHeroTierBadge } from "./main-hero-tier-badge";
import { MainHeroTierMenu } from "./main-hero-tier-menu";

const TIER_GLOW = {
  top: "[--tier:var(--main-tier-top)] shadow-[0_0_0_1px_hsl(var(--tier)/0.55),0_0_22px_5px_hsl(var(--tier)/0.6),0_8px_14px_rgb(0_0_0/0.6)]",
  high: "[--tier:var(--main-tier-priority)] shadow-[0_0_0_1px_hsl(var(--tier)/0.45),0_0_12px_2px_hsl(var(--tier)/0.5),0_8px_14px_rgb(0_0_0/0.6)]",
  default:
    "[--tier:var(--main-tier-picked)] shadow-[0_0_0_1px_hsl(var(--tier)/0.45),0_0_12px_2px_hsl(var(--tier)/0.5),0_8px_14px_rgb(0_0_0/0.6)]",
} as const;

type MainHeroCardProps = {
  hero: string;
  roster: MainRoster;
  onChange: (roster: MainRoster) => void;
};

/** One hero of the select screen: greyed until picked, then lit in its tier's colour. */
export const MainHeroCard = ({ hero, roster, onChange }: MainHeroCardProps) => {
  const { t } = useTranslation();
  const picked = roster.heroes.includes(hero);
  const full = !picked && roster.heroes.length >= MAX_MAIN_HEROES;
  const tier = heroTier(roster.priorities, hero);
  const label = full
    ? t("squads.advanced.rosterFull", { hero })
    : picked
      ? t(`squads.advanced.heroState.${tier}`, { hero })
      : t("squads.heroes.mains.heroOut", { hero });

  return (
    <Tooltip>
      <MainHeroTierMenu hero={hero} onChange={onChange} roster={roster}>
        <TooltipTrigger asChild>
          <button
            aria-label={label}
            className={cn(
              "group relative h-[108px] w-[72px] rounded-[5px] border-[1.5px] border-white/[0.07] bg-[linear-gradient(180deg,hsl(205_8%_13%),hsl(var(--card)))] shadow-[0_2px_5px_rgb(0_0_0/0.5)] transition-[transform,border-color,box-shadow] duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-foreground disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none",
              picked
                ? cn(
                    "z-[2] -translate-y-[3px] rotate-[-1.5deg] scale-[1.04] border-2 border-[hsl(var(--tier))] motion-reduce:transform-none",
                    TIER_GLOW[tier],
                  )
                : "[--tier:var(--main-tier-priority)] enabled:hover:z-[2] enabled:hover:-translate-y-[3px] enabled:hover:border-[hsl(var(--tier)/0.35)] enabled:hover:shadow-[0_6px_12px_rgb(0_0_0/0.6)] enabled:data-[state=open]:-translate-y-[3px] enabled:data-[state=open]:border-[hsl(var(--tier)/0.35)] motion-reduce:enabled:hover:translate-y-0",
            )}
            disabled={full}
            title={full ? label : undefined}
            type='button'>
            <span
              className={cn(
                "absolute inset-0 overflow-hidden rounded-[3px] transition-[filter] duration-150 motion-reduce:transition-none",
                !picked &&
                  "brightness-[0.38] contrast-[0.9] grayscale group-enabled:group-hover:brightness-[0.82] group-enabled:group-hover:grayscale-[0.35] group-data-[state=open]:brightness-[0.82] group-data-[state=open]:grayscale-[0.35]",
              )}>
              <HeroPortrait hero={hero} />
            </span>
            {picked && tier !== "default" && (
              <span className='absolute -bottom-[5px] -left-[5px] z-[3]'>
                <MainHeroTierBadge tier={tier} />
              </span>
            )}
            {!picked && (
              <span
                aria-hidden
                className='pointer-events-none absolute -bottom-[5px] -left-[5px] z-[3] grid h-[17px] w-[19px] place-items-center rounded-[2px_7px_2px_2px] border-[1.5px] border-[hsl(var(--tier)/0.8)] border-dashed bg-[hsl(var(--main-tier-ink)/0.85)] font-bold text-[13px] text-[hsl(var(--tier))] leading-none opacity-0 group-enabled:group-hover:opacity-100 group-data-[state=open]:opacity-100'>
                +
              </span>
            )}
          </button>
        </TooltipTrigger>
      </MainHeroTierMenu>
      <TooltipContent>{hero}</TooltipContent>
    </Tooltip>
  );
};
