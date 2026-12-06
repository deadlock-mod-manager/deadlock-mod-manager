import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@deadlock-mods/ui/components/dropdown-menu";
import {
  CheckIcon,
  CircleIcon,
  MinusIcon,
  PlusIcon,
} from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  heroTier,
  type MainHeroTier,
  type MainRoster,
  setHeroTier,
} from "@/lib/squads/main-priorities";
import { MainHeroTierBadge } from "./main-hero-tier-badge";

const ITEM_CLASS =
  "rounded-[3px] border-transparent border-l-2 px-2 py-[5px] text-[13px] data-[current]:border-[hsl(var(--main-tier-priority))] data-[current]:bg-[hsl(var(--main-tier-priority)/0.14)] data-[highlighted]:border-[hsl(var(--main-tier-priority))] data-[highlighted]:bg-[hsl(var(--main-tier-priority)/0.14)]";

type MainHeroTierMenuProps = {
  hero: string;
  roster: MainRoster;
  onChange: (roster: MainRoster) => void;
  /** The trigger: a single focusable element. */
  children: ReactNode;
};

export const MainHeroTierMenu = ({
  hero,
  roster,
  onChange,
  children,
}: MainHeroTierMenuProps) => {
  const { t } = useTranslation();
  const picked = roster.heroes.includes(hero);
  const tier = heroTier(roster.priorities, hero);
  const choose = (next: MainHeroTier | null) =>
    onChange(setHeroTier(roster, hero, next));
  const current = (
    <span className='ml-auto text-[hsl(var(--main-tier-priority))]'>
      <CheckIcon aria-hidden className='size-3.5' weight='bold' />
      <span className='sr-only'>{t("squads.advanced.currentTier")}</span>
    </span>
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent
        align='start'
        className='min-w-48 rounded border-[hsl(var(--main-tier-priority)/0.3)] bg-popover/95 shadow-[0_10px_24px_rgb(0_0_0/0.7)]'>
        <DropdownMenuLabel className='px-2 pt-1 pb-1.5 font-normal text-[10.5px] text-muted-foreground uppercase tracking-[0.08em]'>
          {hero}
        </DropdownMenuLabel>
        <DropdownMenuItem
          className={ITEM_CLASS}
          disabled={picked}
          onSelect={() => choose("default")}>
          <PlusIcon aria-hidden />
          {t("squads.advanced.addToRoster")}
        </DropdownMenuItem>
        <DropdownMenuItem
          className={ITEM_CLASS}
          disabled={!picked}
          onSelect={() => choose(null)}>
          <MinusIcon aria-hidden />
          {t("squads.advanced.removeFromRoster")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className={ITEM_CLASS}
          data-current={tier === "high" || undefined}
          onSelect={() => choose("high")}>
          <MainHeroTierBadge tier='high' />
          {t("squads.advanced.setPriority")}
          {tier === "high" && current}
        </DropdownMenuItem>
        <DropdownMenuItem
          className={ITEM_CLASS}
          data-current={tier === "top" || undefined}
          onSelect={() => choose("top")}>
          <MainHeroTierBadge tier='top' />
          {t("squads.advanced.setTopPriority")}
          {tier === "top" && current}
        </DropdownMenuItem>
        <DropdownMenuItem
          className={ITEM_CLASS}
          disabled={tier === "default"}
          onSelect={() => choose("default")}>
          <CircleIcon aria-hidden />
          {t("squads.advanced.removePriority")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
