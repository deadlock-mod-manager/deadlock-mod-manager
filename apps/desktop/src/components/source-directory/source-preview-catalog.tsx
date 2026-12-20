import type { SourceDirectoryEntryDto } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@deadlock-mods/ui/components/empty";
import { SearchInput } from "@deadlock-mods/ui/components/search-input";
import { Skeleton } from "@deadlock-mods/ui/components/skeleton";
import { EyeIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import HeroFilter from "@/components/mod-browsing/hero-filter";
import { SortSelect } from "@/components/mod-browsing/sort-select";
import { nativeListingVisible } from "@/lib/mod-sources";
import { matchesHeroFilter, resolveModHero } from "@/lib/mods/hero-resolution";
import { useBrowseNativeSource } from "@/hooks/use-source-directory";
import { sourceHost, timestamp } from "@/lib/source-directory/utils";
import { usePersistedStore } from "@/lib/store";
import type { NativeSourceBrowseListing } from "@/types/generated/NativeSourceBrowseListing";
import { SourcePreviewCard } from "./source-preview-card";

const PREVIEW_SORTS = ["recently updated", "name"] as const;
type PreviewSort = (typeof PREVIEW_SORTS)[number];

const compareListings = (sort: PreviewSort) =>
  sort === "name"
    ? (a: NativeSourceBrowseListing, b: NativeSourceBrowseListing) =>
        a.title.localeCompare(b.title)
    : (a: NativeSourceBrowseListing, b: NativeSourceBrowseListing) =>
        timestamp(b.updatedAt) - timestamp(a.updatedAt);

export const SourcePreviewCatalog = ({
  entry,
  added,
}: {
  entry: Pick<SourceDirectoryEntryDto, "descriptorUrl" | "sourceId">;
  added: boolean;
}) => {
  const { t, i18n } = useTranslation();
  const browse = useBrowseNativeSource(entry);
  const hideAdult = usePersistedStore(
    (state) => state.nsfwSettings.hideNSFW || state.modsFilters.hideNSFW,
  );
  const [search, setSearch] = useState("");
  const [heroes, setHeroes] = useState<string[]>([]);
  const [sort, setSort] = useState<PreviewSort>("recently updated");

  if (browse.isPending) {
    return (
      <div className='grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'>
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton className='h-56 rounded-xl' key={index} />
        ))}
      </div>
    );
  }

  if (browse.isError) {
    return (
      <Empty className='py-16'>
        <EmptyHeader>
          <EmptyMedia variant='icon'>
            <WarningCircleIcon />
          </EmptyMedia>
          <EmptyTitle>{t("sourceDirectory.previewErrorTitle")}</EmptyTitle>
          <EmptyDescription>
            {t("sourceDirectory.previewErrorDescription")}
          </EmptyDescription>
          <p className='break-words text-muted-foreground text-xs'>
            {browse.error.message}
          </p>
          <Button
            className='mt-4'
            isLoading={browse.isRefetching}
            onClick={() => void browse.refetch()}
            variant='outline'>
            {t("sourceDirectory.retry")}
          </Button>
        </EmptyHeader>
      </Empty>
    );
  }

  const visible = browse.data.listings.filter((listing) =>
    nativeListingVisible(listing, hideAdult),
  );
  const needle = search.trim().toLowerCase();
  const items = visible
    .filter(
      (listing) =>
        (!needle || listing.title.toLowerCase().includes(needle)) &&
        (heroes.length === 0 ||
          matchesHeroFilter(
            resolveModHero({ hero: listing.hero, name: listing.title }).hero,
            heroes,
          )),
    )
    .sort(compareListings(sort));
  const downloadHosts = new Intl.ListFormat(i18n.language, {
    type: "conjunction",
  }).format(browse.data.downloadOrigins.map(sourceHost));

  return (
    <div className='space-y-4'>
      <p className='flex items-start gap-2.5 rounded-lg border border-border bg-muted/30 px-4 py-3 text-sm'>
        <EyeIcon aria-hidden className='mt-0.5 size-4 shrink-0' />
        {t(
          added
            ? "sourceDirectory.addedNotice"
            : "sourceDirectory.previewNotice",
          { hosts: downloadHosts },
        )}
      </p>
      <div className='flex flex-wrap items-center gap-2'>
        <div className='w-64'>
          <SearchInput
            aria-label={t("modSources.search")}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t("modSources.search")}
            value={search}
          />
        </div>
        <HeroFilter
          mods={visible.map((listing) => ({
            hero: listing.hero,
            name: listing.title,
          }))}
          onHeroesChange={setHeroes}
          selectedHeroes={heroes}
        />
        <span className='ml-auto text-muted-foreground text-sm'>
          {t("sourceDirectory.modCount", { count: items.length })}
        </span>
        <SortSelect onChange={setSort} options={PREVIEW_SORTS} value={sort} />
      </div>
      {hideAdult &&
        browse.data.listings.some((listing) => listing.isNsfw === null) && (
          <p className='text-muted-foreground text-xs'>
            {t("modSources.unknownClassification")}
          </p>
        )}
      {items.length === 0 ? (
        <p className='py-12 text-center text-muted-foreground text-sm'>
          {t("mods.noModsFound")}
        </p>
      ) : (
        <div className='grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'>
          {items.map((listing) => (
            <SourcePreviewCard key={listing.id} listing={listing} />
          ))}
        </div>
      )}
    </div>
  );
};
