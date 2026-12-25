import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@deadlock-mods/ui/components/alert";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@deadlock-mods/ui/components/empty";
import { Skeleton } from "@deadlock-mods/ui/components/skeleton";
import {
  ArrowClockwiseIcon,
  DownloadSimpleIcon,
  GaugeIcon,
} from "@phosphor-icons/react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { usePerfConfigList } from "@/hooks/performance/use-perf-config-list";
import { getErrorMessage } from "@/lib/errors";
import {
  filterConfigs,
  sortConfigs,
  sourceCounts,
} from "@/lib/performance/config-list";
import { TIERS } from "@/lib/performance/scale";
import { ConfigTable } from "./configs/config-table";
import { ConfigToolbar } from "./configs/config-toolbar";
import { TierPicker } from "./configs/tier-picker";
import { useConfigListView, usePerformanceUi } from "./performance-context";
import { PerformancePacksSection } from "./performance-packs-section";

const ConfigsSkeleton = () => (
  <div className='flex flex-col gap-4'>
    <div className='grid grid-cols-4 gap-2'>
      {TIERS.map((id) => (
        <Skeleton className='h-24 rounded-lg' key={id} />
      ))}
    </div>
    <Skeleton className='h-8 w-80' />
    <div className='flex flex-col gap-1'>
      {["a", "b", "c", "d", "e", "f"].map((key) => (
        <Skeleton className='h-14 rounded-md' key={key} />
      ))}
    </div>
  </div>
);

export const ConfigsTab = () => {
  const { t } = useTranslation();
  const { openImport } = usePerformanceUi();
  const { view, updateView } = useConfigListView();
  const { source, sort, tier } = view;
  const { catalogQuery, items, activeConfigId } = usePerfConfigList();

  const visible = useMemo(
    () => sortConfigs(filterConfigs(items, { source, tier }), sort),
    [items, source, tier, sort],
  );
  const counts = useMemo(() => sourceCounts(items, tier), [items, tier]);

  if (catalogQuery.isPending) return <ConfigsSkeleton />;

  const hasFilters = source !== "all" || tier !== null;

  return (
    <div className='flex flex-col gap-6'>
      {catalogQuery.isError && (
        <Alert
          action={
            <AlertAction
              icon={ArrowClockwiseIcon}
              isLoading={catalogQuery.isRefetching}
              onClick={() => catalogQuery.refetch()}>
              {t("performance.configs.retry")}
            </AlertAction>
          }
          variant='warning'>
          <AlertTitle>{t("performance.configs.catalogError")}</AlertTitle>
          <AlertDescription>
            {getErrorMessage(catalogQuery.error)}
          </AlertDescription>
        </Alert>
      )}

      {items.length > 0 && <TierPicker items={items} />}

      <div className='flex flex-col gap-2'>
        {items.length > 0 && <ConfigToolbar counts={counts} />}

        {visible.length > 0 ? (
          <>
            <h2 className='sr-only'>{t("performance.tabs.configs")}</h2>
            <ConfigTable activeConfigId={activeConfigId} items={visible} />
          </>
        ) : (
          <Empty className='border'>
            <EmptyHeader>
              <EmptyMedia variant='icon'>
                <GaugeIcon />
              </EmptyMedia>
              <EmptyTitle>
                {hasFilters
                  ? t("performance.configs.empty.filteredTitle")
                  : t("performance.configs.empty.title")}
              </EmptyTitle>
              <EmptyDescription>
                {hasFilters
                  ? t("performance.configs.empty.filteredDescription")
                  : t("performance.configs.empty.description")}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              {hasFilters ? (
                <Button
                  onClick={() => updateView({ source: "all", tier: null })}
                  size='sm'
                  variant='outline'>
                  {t("performance.configs.empty.clearFilters")}
                </Button>
              ) : (
                <Button
                  icon={<DownloadSimpleIcon aria-hidden />}
                  onClick={() => openImport()}
                  size='sm'>
                  {t("performance.header.import")}
                </Button>
              )}
            </EmptyContent>
          </Empty>
        )}
      </div>

      <PerformancePacksSection />
    </div>
  );
};
