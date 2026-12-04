import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@deadlock-mods/ui/components/dropdown-menu";
import { CaretUpDownIcon, CheckIcon, PlusIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { HintAnchor } from "@/components/feature-hints/hint-anchor";
import { GameBananaLogo } from "@/components/shared/gamebanana-logo";
import { ModSourceGlyph } from "@/components/shared/mod-source-glyph";
import { StackedPackagesIcon } from "@/components/shared/stacked-packages-icon";
import { useNativeSources } from "@/lib/mod-sources";
import { usePersistedStore } from "@/lib/store";
import { cn } from "@/lib/utils";

interface SourceSelectorProps {
  value: string;
  onChange: (sourceKey: string) => void;
  className?: string;
}

interface SourceChoice {
  key: string;
  name: string;
  icon: ReactNode;
  detail: string;
}

export const SourceSelector = ({
  value,
  onChange,
  className,
}: SourceSelectorProps) => {
  const { t } = useTranslation();
  const sources = useNativeSources();
  const navigate = useNavigate();
  const markFeatureUsed = usePersistedStore((state) => state.markFeatureUsed);
  const openSources = () => {
    markFeatureUsed("custom-mod-sources");
    navigate("/settings", { state: { activeTab: "mods" } });
  };

  // The current source stays listed after it is disabled so the trigger keeps
  // its label while the catalog explains why it is unavailable.
  const choices: SourceChoice[] = [
    {
      key: "gamebanana",
      name: "GameBanana",
      icon: <GameBananaLogo />,
      detail: t("sourceDirectory.builtIn"),
    },
    ...(sources.data ?? [])
      .filter(
        (source) => !source.removed && (source.enabled || source.key === value),
      )
      .map((source) => ({
        key: source.key,
        name: source.descriptor.name,
        icon: <ModSourceGlyph iconUrl={source.descriptor.iconUrl} />,
        detail: source.enabled
          ? t("sourceDirectory.modCount", { count: source.listingCount })
          : t("modSources.sourceDisabled"),
      })),
  ];
  const current = choices.find((choice) => choice.key === value) ?? choices[0];

  const select = (sourceKey: string) => {
    if (sourceKey !== "gamebanana") markFeatureUsed("custom-mod-sources");
    onChange(sourceKey);
  };

  return (
    <DropdownMenu>
      <HintAnchor
        align='end'
        eligible={
          sources.isSuccess &&
          !sources.data.some((source) => !source.removed) &&
          value === "gamebanana"
        }
        hintId='custom-mod-sources'
        onShowMe={openSources}>
        <DropdownMenuTrigger asChild>
          <button
            aria-label={t("modSources.selectSource")}
            className={cn(
              "flex h-11 max-w-72 shrink-0 items-center gap-2.5 rounded-lg border border-border/60 bg-card/50 pr-2.5 pl-2 text-left transition-colors hover:border-foreground/25 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring data-[state=open]:border-foreground/25",
              className,
            )}
            type='button'>
            <span className='flex size-7 shrink-0 items-center justify-center rounded-md bg-muted/60'>
              {current.icon}
            </span>
            <span className='flex min-w-0 flex-col leading-tight'>
              <span className='text-[11px] text-muted-foreground'>
                {t("modSources.switcherLabel")}
              </span>
              <span className='truncate font-medium text-sm'>
                {current.name}
              </span>
            </span>
            <CaretUpDownIcon
              aria-hidden
              className='ml-1 size-4 shrink-0 text-muted-foreground'
            />
          </button>
        </DropdownMenuTrigger>
      </HintAnchor>
      <DropdownMenuContent align='end' className='w-72'>
        <DropdownMenuLabel className='text-muted-foreground text-xs'>
          {t("modSources.menuLabel")}
        </DropdownMenuLabel>
        {choices.map((choice) => (
          <DropdownMenuItem
            className='gap-2.5 py-2'
            key={choice.key}
            onSelect={() => select(choice.key)}>
            <span className='flex size-7 shrink-0 items-center justify-center rounded-md bg-muted/60'>
              {choice.icon}
            </span>
            <span className='flex min-w-0 flex-1 flex-col leading-tight'>
              <span className='truncate font-medium'>{choice.name}</span>
              <span className='truncate text-muted-foreground text-xs'>
                {choice.detail}
              </span>
            </span>
            {choice.key === value && (
              <CheckIcon aria-hidden className='size-4 shrink-0 text-primary' />
            )}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className='gap-2.5'
          onSelect={() => navigate("/sources")}>
          <StackedPackagesIcon aria-hidden className='size-4 shrink-0' />
          {t("modSources.browseSources")}
        </DropdownMenuItem>
        <DropdownMenuItem className='gap-2.5' onSelect={openSources}>
          <PlusIcon aria-hidden className='size-4 shrink-0' />
          {t("modSources.add")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
