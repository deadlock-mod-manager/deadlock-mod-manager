import { useTranslation } from "react-i18next";
import {
  type ConfigListItem,
  filterConfigs,
} from "@/lib/performance/config-list";
import { TIERS } from "@/lib/performance/scale";
import { cn } from "@/lib/utils";
import { useConfigListView } from "../performance-context";
import { TierMark } from "../tier-mark";

/** The tiers from lightest to heaviest cuts; picking one filters the list. */
export const TierPicker = ({ items }: { items: ConfigListItem[] }) => {
  const { t } = useTranslation();
  const { view, updateView } = useConfigListView();
  return (
    <section
      aria-label={t("performance.configs.tierFilter")}
      className='flex flex-col gap-2'>
      <div className='flex justify-between gap-4 font-medium text-muted-foreground text-xs'>
        <span>{t("performance.scale.looks")}</span>
        <span>{t("performance.scale.frames")}</span>
      </div>
      <div className='grid grid-cols-4 gap-2'>
        {TIERS.map((id) => {
          const isSelected = view.tier === id;
          return (
            <button
              aria-pressed={isSelected}
              className={cn(
                "group relative flex min-h-24 min-w-0 flex-col justify-center gap-0.5 overflow-hidden rounded-lg border px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                isSelected
                  ? "border-primary/70 bg-secondary"
                  : "border-transparent bg-card hover:bg-secondary/60",
              )}
              key={id}
              onClick={() => updateView({ tier: isSelected ? null : id })}
              type='button'>
              <TierMark
                className={cn(
                  "absolute top-1/2 -right-16 hidden size-36 -translate-y-1/2 transition-colors lg:block xl:-right-8",
                  isSelected
                    ? "text-primary/55"
                    : "text-primary/25 group-hover:text-primary/35",
                )}
                tier={id}
              />
              <span className='relative flex items-baseline gap-2'>
                <span
                  className={cn(
                    "truncate font-bold text-lg leading-tight",
                    isSelected && "text-primary",
                  )}>
                  {t(`performance.tiers.${id}.label`)}
                </span>
                <span className='text-muted-foreground text-sm tabular-nums'>
                  {
                    filterConfigs(items, { source: view.source, tier: id })
                      .length
                  }
                </span>
              </span>
              <span className='relative text-muted-foreground text-xs lg:max-w-[60%]'>
                {t(`performance.tiers.${id}.description`)}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};
