import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@deadlock-mods/ui/components/select";
import { ArrowsDownUpIcon, XIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { FilterTabs } from "@/components/performance/filter-tabs";
import { TierIcon } from "@/components/performance/tier-icon";
import {
  CONFIG_SORTS,
  CONFIG_SOURCE_FILTERS,
  type ConfigSort,
  type ConfigSourceFilter,
} from "@/lib/performance/config-list";
import { useConfigListView } from "../performance-context";

const isSort = (value: string): value is ConfigSort =>
  CONFIG_SORTS.some((sort) => sort === value);

export const ConfigToolbar = ({
  counts,
}: {
  counts: Record<ConfigSourceFilter, number>;
}) => {
  const { t } = useTranslation();
  const { view, updateView } = useConfigListView();
  const { source, sort, tier } = view;
  return (
    <div className='flex flex-wrap items-center gap-x-5 gap-y-2 border-b'>
      <FilterTabs
        ariaLabel={t("performance.configs.sourceFilter")}
        onValueChange={(next) => updateView({ source: next })}
        tabs={CONFIG_SOURCE_FILTERS.map((filter) => ({
          value: filter,
          label: t(`performance.configs.sourceFilters.${filter}`),
          count: counts[filter],
        }))}
        value={source}
        variant='underline'
      />
      {tier && (
        <button
          aria-label={t("performance.configs.clearTier", {
            tier: t(`performance.tiers.${tier}.label`),
          })}
          className='flex h-6 items-center gap-1.5 rounded-full border bg-card pr-1.5 pl-2 text-foreground text-xs transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
          onClick={() => updateView({ tier: null })}
          type='button'>
          <TierIcon className='size-3.5' tier={tier} />
          {t(`performance.tiers.${tier}.label`)}
          <XIcon aria-hidden className='size-3 text-muted-foreground' />
        </button>
      )}
      <Select
        onValueChange={(value) => {
          if (isSort(value)) updateView({ sort: value });
        }}
        value={sort}>
        <SelectTrigger
          aria-label={t("performance.configs.sortLabel")}
          className='ml-auto h-8 w-auto gap-1.5 border-none bg-transparent px-0 text-foreground text-sm normal-case shadow-none [&>svg]:text-muted-foreground'>
          <ArrowsDownUpIcon
            aria-hidden
            className='size-3.5 text-muted-foreground'
          />
          <SelectValue />
        </SelectTrigger>
        <SelectContent align='end'>
          {CONFIG_SORTS.map((option) => (
            <SelectItem key={option} value={option}>
              {t(`performance.configs.sorts.${option}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
};
