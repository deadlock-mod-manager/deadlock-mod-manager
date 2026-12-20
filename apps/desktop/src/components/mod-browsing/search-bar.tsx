import type { ModDto } from "@deadlock-mods/shared";
import { Badge } from "@deadlock-mods/ui/components/badge";
import { Button } from "@deadlock-mods/ui/components/button";
import { SearchInput } from "@deadlock-mods/ui/components/search-input";
import { Star, X } from "@deadlock-mods/ui/icons";
import { memo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { usePersistedStore } from "@/lib/store";
import { cn, formatFilterDate, isDateFilterActive } from "@/lib/utils";
import { SortType } from "@/lib/constants";
import {
  type AudioQuickFilter,
  type DateFilter,
  DEFAULT_DATE_FILTER,
  type FilterMode,
  type MapQuickFilter,
  type ViewMode,
} from "@/lib/store/slices/ui";
import { ToolbarGroup } from "@/components/shared/toolbar-group";
import { ViewModeToggle } from "@/components/shared/view-mode-toggle";
import CategoryFilter from "./category-filter";
import {
  heroCategoryForKey,
  toggleCatalogFilterCategory,
} from "./catalog-hero-categories";
import {
  broadCategoryLabel,
  type CatalogCategorySelection,
  selectedCategoryLabel,
  selectedCategoryPathLabel,
} from "./catalog-categories";
import FiltersDropdown from "./filters-dropdown";
import HeroFilter from "./hero-filter";
import { SortSelect } from "./sort-select";

type SearchBarProps = {
  searchId: string;
  trailingActions?: ReactNode;
  className?: string;
  inputGroupClassName?: string;
  searchContainerClassName?: string;
  searchInputClassName?: string;
  query: string;
  setQuery: (query: string) => void;
  sortType?: SortType;
  setSortType?: (sortType: SortType) => void;
  /** Source for the hero and category menus; only these fields are read. */
  mods: Array<
    Pick<ModDto, "category" | "hero" | "name"> & {
      detectedHero?: string | null;
      heroOverride?: string | null;
    }
  >;
  selectedCategories: string[];
  onCategoriesChange: (categories: string[]) => void;
  catalogCategories?: CatalogCategorySelection;
  selectedHeroes: string[];
  onHeroesChange: (heroes: string[]) => void;
  hideNSFW: boolean;
  onHideNSFWChange: (hideNSFW: boolean) => void;
  nsfwOnly?: boolean;
  onNSFWOnlyChange?: (nsfwOnly: boolean) => void;
  // Local libraries filter by audio/map flags; the store has section tabs.
  audioQuickFilter?: AudioQuickFilter;
  onAudioQuickFilterChange?: (value: AudioQuickFilter) => void;
  mapQuickFilter?: MapQuickFilter;
  onMapQuickFilterChange?: (value: MapQuickFilter) => void;
  hideOutdated: boolean;
  onHideOutdatedChange: (hideOutdated: boolean) => void;
  filterMode: FilterMode;
  onFilterModeChange: (filterMode: FilterMode) => void;
  showSortControl?: boolean;
  showFavoritesFilter?: boolean;
  showFavoritesOnly?: boolean;
  onShowFavoritesOnlyChange?: (value: boolean) => void;
  hideMapFilter?: boolean;
  updatedFilter?: DateFilter;
  onUpdatedFilterChange?: (value: DateFilter) => void;
  addedFilter?: DateFilter;
  onAddedFilterChange?: (value: DateFilter) => void;
  viewModeControl?: { value: ViewMode; onChange: (mode: ViewMode) => void };
};

const getHeroDisplayName = (hero: string) =>
  hero === "None" ? "General/Other" : hero;

const SearchBar = ({
  searchId,
  trailingActions,
  className,
  inputGroupClassName,
  searchContainerClassName,
  searchInputClassName,
  query,
  setQuery,
  sortType,
  setSortType,
  mods,
  selectedCategories,
  onCategoriesChange,
  catalogCategories,
  selectedHeroes,
  onHeroesChange,
  hideNSFW,
  onHideNSFWChange,
  nsfwOnly,
  onNSFWOnlyChange,
  audioQuickFilter,
  onAudioQuickFilterChange,
  mapQuickFilter,
  onMapQuickFilterChange,
  hideOutdated,
  onHideOutdatedChange,
  filterMode,
  onFilterModeChange,
  showSortControl = true,
  showFavoritesFilter = false,
  showFavoritesOnly = false,
  onShowFavoritesOnlyChange,
  hideMapFilter,
  updatedFilter,
  onUpdatedFilterChange,
  addedFilter,
  onAddedFilterChange,
  viewModeControl,
}: SearchBarProps) => {
  const { t } = useTranslation();
  const updatedActive = updatedFilter
    ? isDateFilterActive(updatedFilter)
    : false;
  const addedActive = addedFilter ? isDateFilterActive(addedFilter) : false;
  const favoritesCount = usePersistedStore((state) => state.favorites.length);

  const removeCategory = (categoryToRemove: string) => {
    onCategoriesChange(
      selectedCategories.filter((cat) => cat !== categoryToRemove),
    );
  };

  const removeHero = (heroToRemove: string) => {
    onHeroesChange(selectedHeroes.filter((hero) => hero !== heroToRemove));
  };

  const clearAllFilters = () => {
    if (catalogCategories)
      catalogCategories.onSelectionChange({
        categories: [],
        keys: [],
        heroes: [],
      });
    else {
      onCategoriesChange([]);
      onHeroesChange([]);
    }
    onHideNSFWChange(false);
    onNSFWOnlyChange?.(false);
    onAudioQuickFilterChange?.("off");
    onMapQuickFilterChange?.("off");
    onHideOutdatedChange(false);
    onFilterModeChange("include");
    onShowFavoritesOnlyChange?.(false);
    onUpdatedFilterChange?.(DEFAULT_DATE_FILTER);
    onAddedFilterChange?.(DEFAULT_DATE_FILTER);
  };

  const dateFilterLabel = (filter: DateFilter) => {
    if (filter.period !== "custom") {
      return t(`filters.datePeriod.${filter.period}`);
    }
    const from = formatFilterDate(filter.from);
    const to = formatFilterDate(filter.to);
    if (from && to) return t("filters.dateBetween", { from, to });
    return from
      ? t("filters.dateSince", { date: from })
      : t("filters.dateUntil", { date: to });
  };

  const hasActiveFilters =
    selectedCategories.length > 0 ||
    (catalogCategories?.selectedKeys.length ?? 0) > 0 ||
    selectedHeroes.length > 0 ||
    hideNSFW ||
    nsfwOnly ||
    (audioQuickFilter ?? "off") !== "off" ||
    (!hideMapFilter && (mapQuickFilter ?? "off") !== "off") ||
    hideOutdated ||
    showFavoritesOnly ||
    updatedActive ||
    addedActive;

  const sortControl =
    showSortControl && sortType && setSortType
      ? { value: sortType, onChange: setSortType }
      : null;
  const showTrailing =
    showFavoritesFilter ||
    Boolean(viewModeControl) ||
    Boolean(sortControl) ||
    Boolean(trailingActions);

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div
        className={cn(
          "flex flex-wrap items-center gap-2",
          inputGroupClassName,
        )}>
        <div
          className={cn(
            "min-w-48 max-w-sm flex-1 overflow-visible",
            searchContainerClassName,
          )}>
          <SearchInput
            className={cn("w-full", searchInputClassName)}
            id={searchId}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("mods.searchPlaceholder")}
            value={query}
          />
        </div>
        <HeroFilter
          mods={mods}
          onHeroesChange={onHeroesChange}
          selectedHeroes={selectedHeroes}
        />
        <CategoryFilter
          catalogCategories={catalogCategories}
          mods={mods}
          onCategoriesChange={onCategoriesChange}
          selectedCategories={selectedCategories}
        />
        <FiltersDropdown
          addedFilter={addedFilter}
          audioQuickFilter={audioQuickFilter}
          filterMode={filterMode}
          hideMapFilter={hideMapFilter}
          hideNSFW={hideNSFW}
          hideOutdated={hideOutdated}
          mapQuickFilter={mapQuickFilter}
          nsfwOnly={nsfwOnly}
          onAddedFilterChange={onAddedFilterChange}
          onAudioQuickFilterChange={onAudioQuickFilterChange}
          onFilterModeChange={onFilterModeChange}
          onHideNSFWChange={onHideNSFWChange}
          onHideOutdatedChange={onHideOutdatedChange}
          onMapQuickFilterChange={onMapQuickFilterChange}
          onNSFWOnlyChange={onNSFWOnlyChange}
          onUpdatedFilterChange={onUpdatedFilterChange}
          updatedFilter={updatedFilter}
        />
        {showTrailing && (
          <div className='ml-auto flex items-center gap-2'>
            {showFavoritesFilter && (
              <Button
                aria-pressed={showFavoritesOnly}
                className={cn(
                  "gap-2 px-3",
                  showFavoritesOnly
                    ? "border-yellow-500/50 bg-yellow-500/10 text-yellow-400 hover:bg-yellow-500/20 hover:text-yellow-300"
                    : "font-normal text-muted-foreground hover:text-foreground",
                )}
                onClick={() => onShowFavoritesOnlyChange?.(!showFavoritesOnly)}
                variant='outline'>
                <Star
                  className={cn(
                    "h-4 w-4",
                    showFavoritesOnly && "fill-yellow-400 text-yellow-400",
                  )}
                />
                {t("favorites.title")}
                {favoritesCount > 0 && (
                  <span className='rounded-full bg-muted px-1.5 text-[11px] text-muted-foreground tabular-nums leading-4'>
                    {favoritesCount}
                  </span>
                )}
              </Button>
            )}
            {viewModeControl ? (
              <ToolbarGroup>
                {sortControl && (
                  <>
                    <SortSelect
                      {...sortControl}
                      grouped
                      options={Object.values(SortType)}
                    />
                    <span aria-hidden className='h-4 w-px bg-border' />
                  </>
                )}
                <ViewModeToggle {...viewModeControl} />
              </ToolbarGroup>
            ) : (
              sortControl && (
                <SortSelect
                  {...sortControl}
                  options={Object.values(SortType)}
                />
              )
            )}
            {trailingActions}
          </div>
        )}
      </div>

      {/* Active Filters */}
      {hasActiveFilters && (
        <div className='flex flex-wrap items-center gap-2'>
          <span className='text-muted-foreground text-sm'>
            {filterMode === "include"
              ? t("filters.includingFilters")
              : t("filters.excludingFilters")}
          </span>

          {/* Category badges */}
          {selectedCategories.map((category) => (
            <Badge
              className='flex items-center gap-1'
              key={`category-${category}`}
              variant='secondary'>
              {t("filters.categoryLabel")}{" "}
              {broadCategoryLabel(category, !!catalogCategories, t)}
              <button
                aria-label={t("filters.removeCategory", {
                  name: broadCategoryLabel(category, !!catalogCategories, t),
                })}
                className='ml-1 rounded-full p-0.5 hover:bg-muted'
                onClick={() => removeCategory(category)}
                type='button'>
                <X className='h-3 w-3' />
              </button>
            </Badge>
          ))}

          {catalogCategories?.selectedKeys
            .filter(
              (key) =>
                heroCategoryForKey(key, catalogCategories.paths)?.category
                  .key !== key,
            )
            .map((key) => (
              <Badge
                className='flex items-center gap-1'
                key={`category-key-${key}`}
                variant='secondary'>
                {t("filters.categoryLabel")}{" "}
                {selectedCategoryPathLabel(key, catalogCategories.paths, t)}
                <button
                  aria-label={t("filters.removeCategory", {
                    name: selectedCategoryLabel(
                      key,
                      catalogCategories.paths,
                      t,
                    ),
                  })}
                  className='ml-1 rounded-full p-0.5 hover:bg-muted'
                  onClick={() =>
                    catalogCategories.onSelectionChange(
                      toggleCatalogFilterCategory(
                        key,
                        {
                          categories: selectedCategories,
                          heroes: selectedHeroes,
                          keys: catalogCategories.selectedKeys,
                        },
                        catalogCategories.paths,
                      ),
                    )
                  }
                  type='button'>
                  <X className='h-3 w-3' />
                </button>
              </Badge>
            ))}

          {/* Hero badges */}
          {selectedHeroes.map((hero) => (
            <Badge
              className='flex items-center gap-1'
              key={`hero-${hero}`}
              variant='secondary'>
              {t("filters.heroLabel")}
              {hero !== "None" && <HeroIcon className='h-4 w-4' hero={hero} />}
              {getHeroDisplayName(hero)}
              <button
                aria-label={t("filters.removeHero", {
                  name: getHeroDisplayName(hero),
                })}
                className='ml-1 rounded-full p-0.5 hover:bg-muted'
                onClick={() => removeHero(hero)}
                type='button'>
                <X className='h-3 w-3' />
              </button>
            </Badge>
          ))}

          {/* NSFW filter badge */}
          {hideNSFW && (
            <Badge className='flex items-center gap-1' variant='destructive'>
              {t("filters.hideNSFW")}
              <button
                className='ml-1 rounded-full p-0.5 hover:bg-muted'
                onClick={() => onHideNSFWChange(false)}
                type='button'>
                <X className='h-3 w-3' />
              </button>
            </Badge>
          )}

          {nsfwOnly && (
            <Badge className='flex items-center gap-1' variant='destructive'>
              {t("filters.nsfwOnly")}
              <button
                className='ml-1 rounded-full p-0.5 hover:bg-muted'
                onClick={() => onNSFWOnlyChange?.(false)}
                type='button'>
                <X className='h-3 w-3' />
              </button>
            </Badge>
          )}

          {/* Audio filter badge */}
          {audioQuickFilter && audioQuickFilter !== "off" && (
            <Badge className='flex items-center gap-1' variant='secondary'>
              {audioQuickFilter === "only"
                ? t("filters.audioModsOnly")
                : t("filters.excludeAudioMods")}
              <button
                className='ml-1 rounded-full p-0.5 hover:bg-muted'
                onClick={() => onAudioQuickFilterChange?.("off")}
                type='button'>
                <X className='h-3 w-3' />
              </button>
            </Badge>
          )}

          {!hideMapFilter && mapQuickFilter && mapQuickFilter !== "off" && (
            <Badge className='flex items-center gap-1' variant='secondary'>
              {mapQuickFilter === "only"
                ? t("filters.mapsModsOnly")
                : t("filters.excludeMapsMods")}
              <button
                className='ml-1 rounded-full p-0.5 hover:bg-muted'
                onClick={() => onMapQuickFilterChange?.("off")}
                type='button'>
                <X className='h-3 w-3' />
              </button>
            </Badge>
          )}

          {/* Broken/Outdated filter badge */}
          {hideOutdated && (
            <Badge className='flex items-center gap-1' variant='secondary'>
              {t("filters.hideOutdated")}
              <button
                className='ml-1 rounded-full p-0.5 hover:bg-muted'
                onClick={() => onHideOutdatedChange(false)}
                type='button'>
                <X className='h-3 w-3' />
              </button>
            </Badge>
          )}

          {updatedFilter && updatedActive && (
            <Badge className='flex items-center gap-1' variant='secondary'>
              {t("filters.updatedLabel")} {dateFilterLabel(updatedFilter)}
              <button
                className='ml-1 rounded-full p-0.5 hover:bg-muted'
                onClick={() => onUpdatedFilterChange?.(DEFAULT_DATE_FILTER)}
                type='button'>
                <X className='h-3 w-3' />
              </button>
            </Badge>
          )}

          {addedFilter && addedActive && (
            <Badge className='flex items-center gap-1' variant='secondary'>
              {t("filters.addedLabel")} {dateFilterLabel(addedFilter)}
              <button
                className='ml-1 rounded-full p-0.5 hover:bg-muted'
                onClick={() => onAddedFilterChange?.(DEFAULT_DATE_FILTER)}
                type='button'>
                <X className='h-3 w-3' />
              </button>
            </Badge>
          )}

          {showFavoritesOnly && (
            <Badge className='flex items-center gap-1' variant='secondary'>
              <Star className='h-3 w-3 fill-yellow-400 text-yellow-400' />
              {t("favorites.title")}
              <button
                className='ml-1 rounded-full p-0.5 hover:bg-muted'
                onClick={() => onShowFavoritesOnlyChange?.(false)}
                type='button'>
                <X className='h-3 w-3' />
              </button>
            </Badge>
          )}

          {/* Clear all button */}
          <button
            className='text-muted-foreground text-xs underline hover:text-foreground'
            onClick={clearAllFilters}
            type='button'>
            {t("filters.clearAll")}
          </button>
        </div>
      )}
    </div>
  );
};

export default memo(SearchBar);
