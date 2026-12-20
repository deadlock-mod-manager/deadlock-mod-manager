import { Suspense, useCallback } from "react";
import { useSearchParams } from "react-router";
import { SourceSelector } from "@/components/mod-browsing/source-selector";
import { NativeSourceCatalog } from "@/components/mod-browsing/catalog/native-source-catalog";
import { useTranslation } from "react-i18next";
import ContentTypeTabs from "@/components/mod-browsing/content-type-tabs";
import {
  CollectionGrid,
  CollectionGridSkeleton,
} from "@/components/collections/collection-grid";
import ErrorBoundary from "@/components/shared/error-boundary";
import PageTitle from "@/components/shared/page-title";
import { useExperimentalFeature } from "@/hooks/use-experimental-feature";
import { usePersistedStore } from "@/lib/store";
import type { ContentType } from "@/lib/store/slices/ui";
import { GetModsData } from "@/components/mod-browsing/catalog/get-mods-data";
import { ModsPageSkeleton } from "@/components/mod-browsing/catalog/mods-page-skeleton";

// Without the custom-maps feature there is no Maps tab, so a stored "map"
// falls back to Mods (where maps stay mixed in).
const resolveContentType = (
  stored: ContentType | undefined,
  isCustomMapsEnabled: boolean,
): ContentType =>
  stored === "map" && !isCustomMapsEnabled ? "mod" : (stored ?? "mod");

const GetMods = () => {
  const { t } = useTranslation();
  // In the URL so a source link can open the Store on the source it added.
  const [searchParams, setSearchParams] = useSearchParams();
  const sourceKey = searchParams.get("source") ?? "gamebanana";
  const setSourceKey = useCallback(
    (key: string) =>
      setSearchParams(key === "gamebanana" ? {} : { source: key }, {
        replace: true,
      }),
    [setSearchParams],
  );
  const isCustomMapsEnabled = useExperimentalFeature("custom-maps");
  const storedContentType = usePersistedStore(
    (state) => state.modsFilters.contentType,
  );
  const updateModsFilters = usePersistedStore(
    (state) => state.updateModsFilters,
  );
  const contentType = resolveContentType(
    storedContentType,
    isCustomMapsEnabled,
  );
  const handleContentTypeChange = useCallback(
    (next: ContentType) =>
      updateModsFilters({
        contentType: next,
        selectedCategories: [],
        selectedCategoryKeys: [],
      }),
    [updateModsFilters],
  );

  return (
    <div className='flex h-full min-h-0 w-full flex-col px-4'>
      <div className='mb-5 border-border/60 border-b'>
        <div className='flex items-center justify-between gap-6 pb-4'>
          <PageTitle
            subtitle={t("mods.subtitle")}
            title={t("navigation.getMods")}
          />
          <SourceSelector onChange={setSourceKey} value={sourceKey} />
        </div>
        <ContentTypeTabs
          className='-mb-px'
          onChange={handleContentTypeChange}
          showMaps={isCustomMapsEnabled}
          value={contentType}
        />
      </div>
      {sourceKey !== "gamebanana" ? (
        <NativeSourceCatalog sourceKey={sourceKey} contentType={contentType} />
      ) : contentType === "collection" ? (
        <Suspense fallback={<CollectionGridSkeleton />}>
          <ErrorBoundary>
            <CollectionGrid />
          </ErrorBoundary>
        </Suspense>
      ) : (
        <Suspense fallback={<ModsPageSkeleton />}>
          <ErrorBoundary>
            <GetModsData contentType={contentType} />
          </ErrorBoundary>
        </Suspense>
      )}
    </div>
  );
};

export const GetMaps = () => {
  const { t } = useTranslation();

  return (
    <div className='flex h-full min-h-0 w-full flex-col px-4'>
      <PageTitle
        className='mb-4'
        subtitle={t("mods.mapsSubtitle")}
        title={t("navigation.maps")}
      />
      <Suspense fallback={<ModsPageSkeleton />}>
        <ErrorBoundary>
          <GetModsData contentType='map' mapsOnly />
        </ErrorBoundary>
      </Suspense>
    </div>
  );
};

export default GetMods;
