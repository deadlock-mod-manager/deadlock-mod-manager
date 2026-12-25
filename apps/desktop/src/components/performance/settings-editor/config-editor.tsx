import { Button } from "@deadlock-mods/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@deadlock-mods/ui/components/empty";
import { Skeleton } from "@deadlock-mods/ui/components/skeleton";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { useStoredRequestOptions } from "@/hooks/performance/use-perf-config-list";
import { useApplyPerfConfig } from "@/hooks/performance/use-perf-mutations";
import {
  usePerfCatalog,
  usePerfResolve,
} from "@/hooks/performance/use-perf-queries";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { getErrorMessage } from "@/lib/errors";
import {
  applySourceFor,
  assignedTier,
  buildConfigList,
} from "@/lib/performance/config-list";
import {
  type EditorConfigOption,
  isAppliedAs,
  withDraft,
} from "@/lib/performance/editor/configs";
import {
  applyDraftAction,
  countUnsavedChanges,
  type DraftAction,
  overridesByKey,
} from "@/lib/performance/editor/draft";
import {
  type EditorFilter,
  filterCounts,
  groupEntries,
  isEngineSectionEntry,
} from "@/lib/performance/editor/filter";
import { initialValueFor } from "@/lib/performance/editor/values";
import { pathKey } from "@/lib/performance/request";
import { usePersistedStore } from "@/lib/store";
import type { CategoryInfo } from "@/types/generated/CategoryInfo";
import type { ConvarMeta } from "@/types/generated/ConvarMeta";
import type { PerfApplyRequest } from "@/types/generated/PerfApplyRequest";
import { AddSettingPopover } from "./add-setting-popover";
import { ApplyBar } from "./apply-bar";
import { CategoryRail } from "./category-rail";
import { EditorHeader } from "./editor-header";
import { ConvarNamesToggle, EditorToolbar } from "./editor-toolbar";
import { useEditorDrafts } from "./editor-drafts-context";
import { EngineSectionsToggle } from "./engine-sections-toggle";
import { EntryGroup } from "./entry-group";
import { entryDomId } from "./entry-row";
import { NoMatches } from "./no-matches";
import { OpenInEditorButton } from "../open-in-editor-button";

const RESOLVE_DEBOUNCE_MS = 250;
const HIGHLIGHT_MS = 1600;

type ConfigEditorProps = {
  /** The config's request without tweaks. */
  base: PerfApplyRequest;
  options: EditorConfigOption[];
  categories: CategoryInfo[];
  desired: PerfApplyRequest | null;
  gameinfoFound: boolean;
  onSelectConfig: (configId: string) => void;
};

const EditorSkeleton = () => (
  <div className='grid grid-cols-[12.5rem_minmax(0,1fr)] gap-5'>
    <div className='space-y-2'>
      {Array.from({ length: 8 }, (_, index) => (
        <Skeleton className='h-7 w-full' key={index} />
      ))}
    </div>
    <div className='space-y-2'>
      {Array.from({ length: 6 }, (_, index) => (
        <Skeleton className='h-16 w-full' key={index} />
      ))}
    </div>
  </div>
);

export const ConfigEditor = ({
  base,
  options,
  categories,
  desired,
  gameinfoFound,
  onSelectConfig,
}: ConfigEditorProps) => {
  const { t } = useTranslation();
  const configId = base.configId;

  const userConfigs = usePersistedStore((state) => state.perfUserConfigs);
  const setPerfOverrides = usePersistedStore((state) => state.setPerfOverrides);
  const setPerfIncludeEngineSections = usePersistedStore(
    (state) => state.setPerfIncludeEngineSections,
  );
  const apply = useApplyPerfConfig();
  const { data: catalog } = usePerfCatalog();
  const items = useMemo(
    () => buildConfigList(catalog, userConfigs, null),
    [catalog, userConfigs],
  );

  const { drafts, updateDraft } = useEditorDrafts();
  const saved = useStoredRequestOptions(configId);
  const draft = drafts[configId] ?? saved;
  const unsavedCount = countUnsavedChanges(saved, draft);
  const appliedAsSaved = isAppliedAs(configId, saved, desired);

  const dispatch = useCallback(
    (action: DraftAction) =>
      updateDraft(configId, (current) => {
        const next = applyDraftAction(current ?? saved, action);
        return countUnsavedChanges(saved, next) === 0 ? null : next;
      }),
    [configId, saved, updateDraft],
  );

  const request = useMemo(() => withDraft(base, draft), [base, draft]);
  const debouncedRequest = useDebouncedValue(request, RESOLVE_DEBOUNCE_MS);
  const resolve = usePerfResolve(debouncedRequest);
  const entries = resolve.data?.entries;

  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [filter, setFilter] = useState<EditorFilter>("differs");
  const [showKeys, setShowKeys] = useState(true);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [addOpen, setAddOpen] = useState(false);
  const [addQuery, setAddQuery] = useState("");
  const [pendingScrollKey, setPendingScrollKey] = useState<string | null>(null);
  const [highlightKey, setHighlightKey] = useState<string | null>(null);
  // The category last picked in the rail; `token` replays the flash on a repeat click.
  const [flashedCategory, setFlashedCategory] = useState<{
    id: string;
    token: number;
  } | null>(null);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);

  const overrides = useMemo(
    () => overridesByKey(draft.overrides),
    [draft.overrides],
  );
  const changedKeys = useMemo(() => new Set(overrides.keys()), [overrides]);
  const groups = useMemo(
    () =>
      groupEntries(entries ?? [], categories, {
        search: deferredSearch,
        filter,
        changedKeys,
      }),
    [entries, categories, deferredSearch, filter, changedKeys],
  );
  const visibleGroups = groups.filter((group) => group.entries.length > 0);
  const counts = filterCounts(groups);
  const configKeys = useMemo(
    () => new Set((entries ?? []).map((entry) => pathKey(entry.path))),
    [entries],
  );
  const engineEntries = useMemo(
    () => (entries ?? []).filter(isEngineSectionEntry),
    [entries],
  );
  const engineSections = useMemo(
    () => [...new Set(engineEntries.map((entry) => entry.path[0]))],
    [engineEntries],
  );

  const groupElements = useRef(new Map<string, HTMLElement>());
  const registerGroup = useCallback(
    (id: string, element: HTMLElement | null) => {
      if (element) groupElements.current.set(id, element);
      else groupElements.current.delete(id);
    },
    [],
  );
  const visibleGroupIds = visibleGroups.map((group) => group.id).join("|");

  useEffect(() => {
    if (visibleGroupIds === "") return;
    const observer = new IntersectionObserver(
      (records) => {
        const entering = records.find((record) => record.isIntersecting);
        const id = entering?.target.getAttribute("data-category");
        if (id) setActiveCategory(id);
      },
      { rootMargin: "-80px 0px -65% 0px" },
    );
    for (const element of groupElements.current.values()) {
      observer.observe(element);
    }
    return () => observer.disconnect();
  }, [visibleGroupIds]);

  useEffect(() => {
    if (!pendingScrollKey) return;
    const element = document.getElementById(entryDomId(pendingScrollKey));
    if (!element) return;
    element.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightKey(pendingScrollKey);
    setPendingScrollKey(null);
  }, [pendingScrollKey, groups]);

  useEffect(() => {
    if (!highlightKey) return;
    const timer = setTimeout(() => setHighlightKey(null), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [highlightKey]);

  const toggleExpanded = useCallback(
    (id: string) =>
      setExpanded((current) => {
        const next = new Set(current);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    [],
  );

  const scrollToCategory = (id: string) => {
    setActiveCategory(id);
    setFlashedCategory((previous) => ({
      id,
      token: (previous?.token ?? 0) + 1,
    }));
    const element = groupElements.current.get(id);
    if (!element) return;
    element.scrollIntoView({ behavior: "smooth", block: "start" });
    // Groups render as the page scrolls past them (content-visibility) and
    // change height on the way, so the smooth scroll can overshoot; settle on
    // the group once it ends.
    document.addEventListener(
      "scrollend",
      () => element.scrollIntoView({ block: "start" }),
      { capture: true, once: true },
    );
  };

  const openAddSetting = (query: string) => {
    setAddQuery(query);
    setAddOpen(true);
  };

  const pickConvar = (meta: ConvarMeta) => {
    const path = ["ConVars", meta.name];
    const key = pathKey(path);
    const existing = entries?.find((entry) => pathKey(entry.path) === key);
    if (!existing) {
      dispatch({ kind: "set", path, value: initialValueFor(meta) });
    }
    setSearch("");
    setFilter("all");
    setExpanded((current) =>
      new Set(current).add(existing?.category ?? meta.category),
    );
    setPendingScrollKey(key);
    setAddOpen(false);
  };

  const discard = () => updateDraft(configId, () => null);

  const applyDraft = () => {
    setPerfOverrides(configId, draft.overrides);
    setPerfIncludeEngineSections(configId, draft.includeEngineSections);
    updateDraft(configId, () => null);
    apply.mutate({
      request,
      source: applySourceFor(configId, userConfigs),
      entryPoint: "editor",
    });
  };

  // A search is cleared first; the filter only widens once there's no search left.
  const showMore = () => {
    if (search.trim() !== "") setSearch("");
    else setFilter("all");
  };

  const renderList = () => {
    if (!resolve.data && resolve.isError) {
      return (
        <Empty className='border'>
          <EmptyHeader>
            <EmptyTitle>{t("performance.editor.loadError.title")}</EmptyTitle>
            <EmptyDescription>
              {getErrorMessage(resolve.error)}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              onClick={() => resolve.refetch()}
              size='sm'
              variant='outline'>
              {t("performance.editor.loadError.retry")}
            </Button>
          </EmptyContent>
        </Empty>
      );
    }
    if (!resolve.data) return <EditorSkeleton />;

    if (resolve.data.entries.length === 0) {
      return (
        <Empty className='border'>
          <EmptyHeader>
            <EmptyTitle>{t("performance.editor.noEntries.title")}</EmptyTitle>
            <EmptyDescription>
              {t("performance.editor.noEntries.description")}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              onClick={() => openAddSetting("")}
              size='sm'
              variant='outline'>
              {t("performance.editor.toolbar.addSetting")}
            </Button>
          </EmptyContent>
        </Empty>
      );
    }

    return (
      <div className='grid grid-cols-[12.5rem_minmax(0,1fr)] gap-5'>
        <CategoryRail
          activeId={activeCategory}
          groups={groups}
          onSelect={scrollToCategory}
        />
        <div className='min-w-0 space-y-4'>
          {visibleGroups.length === 0 ? (
            <NoMatches
              filter={filter}
              onSearchAll={openAddSetting}
              onShowAll={showMore}
              search={search}
            />
          ) : (
            visibleGroups.map((group) => (
              <EntryGroup
                engineIncluded={draft.includeEngineSections}
                expanded={expanded.has(group.id)}
                flashToken={
                  flashedCategory?.id === group.id
                    ? flashedCategory.token
                    : null
                }
                group={group}
                highlightKey={highlightKey}
                key={group.id}
                onAction={dispatch}
                onToggleExpanded={toggleExpanded}
                overrides={overrides}
                registerElement={registerGroup}
                showKeys={showKeys}
              />
            ))
          )}
        </div>
      </div>
    );
  };

  return (
    <div className='flex flex-col gap-4'>
      <EditorHeader
        actions={
          <>
            {engineEntries.length > 0 && (
              <EngineSectionsToggle
                count={engineEntries.length}
                included={draft.includeEngineSections}
                onIncludedChange={(include) =>
                  dispatch({ kind: "includeEngineSections", include })
                }
                sections={engineSections}
              />
            )}
            <ConvarNamesToggle
              onShowKeysChange={setShowKeys}
              showKeys={showKeys}
            />
            <OpenInEditorButton />
          </>
        }
        appliedConfigId={desired?.configId ?? null}
        assignedTier={assignedTier(
          items.find((item) => item.configId === configId),
        )}
        isUpdating={
          resolve.data !== undefined &&
          (resolve.isFetching || request !== debouncedRequest)
        }
        onChange={onSelectConfig}
        options={options}
        resolved={resolve.data}
        value={configId}
      />
      <EditorToolbar
        addSetting={
          <AddSettingPopover
            configKeys={configKeys}
            initialQuery={addQuery}
            onOpenChange={(open) => {
              if (!open) setAddQuery("");
              setAddOpen(open);
            }}
            onPick={pickConvar}
            open={addOpen}
          />
        }
        counts={counts}
        filter={filter}
        onFilterChange={setFilter}
        onSearchChange={setSearch}
        search={search}
      />
      {renderList()}
      {(unsavedCount > 0 || !appliedAsSaved || apply.isPending) && (
        <ApplyBar
          canApply={gameinfoFound}
          configName={base.name}
          isApplying={apply.isPending}
          onApply={applyDraft}
          onDiscard={discard}
          unsavedCount={unsavedCount}
        />
      )}
    </div>
  );
};
