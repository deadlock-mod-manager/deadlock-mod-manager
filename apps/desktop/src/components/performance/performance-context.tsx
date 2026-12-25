import {
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useState,
} from "react";
import { EditorDraftsProvider } from "@/components/performance/settings-editor/editor-drafts-context";
import type {
  ConfigSort,
  ConfigSourceFilter,
} from "@/lib/performance/config-list";
import type { ShownTier } from "@/lib/performance/scale";
import type { ImportSource } from "@/types/generated/ImportSource";

const PERFORMANCE_TABS = [
  "configs",
  "editor",
  "video",
  "history",
  "howItWorks",
] as const;

type PerformanceTab = (typeof PERFORMANCE_TABS)[number];

export const isPerformanceTab = (value: string): value is PerformanceTab =>
  PERFORMANCE_TABS.some((tab) => tab === value);

type ListView = {
  source: ConfigSourceFilter;
  sort: ConfigSort;
  tier: ShownTier | null;
};

type PerformanceUi = {
  tab: PerformanceTab;
  setTab: (tab: PerformanceTab) => void;
  /** Config whose details sheet is open (`preset:<id>`, `user:<uuid>` or `community:<id>`). */
  detailsConfigId: string | null;
  openDetails: (configId: string | null) => void;
  importSource: ImportSource | null;
  importOpen: boolean;
  openImport: (source?: ImportSource) => void;
  closeImport: () => void;
  /** Config the settings editor shows; `null` follows the applied config. */
  editorConfigId: string | null;
  openEditor: (configId?: string | null) => void;
};

const PerformanceUiContext = createContext<PerformanceUi | null>(null);

type ConfigListView = {
  view: ListView;
  updateView: (change: Partial<ListView>) => void;
};

/** Separate, so filtering doesn't re-render the hidden settings editor. */
const ConfigListViewContext = createContext<ConfigListView | null>(null);

export const PerformanceUiProvider = ({
  children,
}: {
  children: ReactNode;
}) => {
  const [tab, setTab] = useState<PerformanceTab>("configs");
  const [view, setView] = useState<ListView>({
    source: "all",
    sort: "recommended",
    tier: null,
  });
  const [detailsConfigId, openDetails] = useState<string | null>(null);
  const [importSource, setImportSource] = useState<ImportSource | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [editorConfigId, setEditorConfigId] = useState<string | null>(null);

  const value = useMemo<PerformanceUi>(
    () => ({
      tab,
      setTab,
      detailsConfigId,
      openDetails,
      importSource,
      importOpen,
      openImport: (source) => {
        setImportSource(source ?? null);
        setImportOpen(true);
      },
      closeImport: () => {
        setImportOpen(false);
        setImportSource(null);
      },
      editorConfigId,
      openEditor: (configId) => {
        setEditorConfigId(configId ?? null);
        setTab("editor");
      },
    }),
    [tab, detailsConfigId, importSource, importOpen, editorConfigId],
  );

  const listView = useMemo<ConfigListView>(
    () => ({
      view,
      updateView: (change) => setView((current) => ({ ...current, ...change })),
    }),
    [view],
  );

  return (
    <PerformanceUiContext.Provider value={value}>
      <ConfigListViewContext.Provider value={listView}>
        <EditorDraftsProvider>{children}</EditorDraftsProvider>
      </ConfigListViewContext.Provider>
    </PerformanceUiContext.Provider>
  );
};

export const usePerformanceUi = () => {
  const context = useContext(PerformanceUiContext);
  if (!context) {
    throw new Error(
      "usePerformanceUi must be used inside PerformanceUiProvider",
    );
  }
  return context;
};

/** The config list's filters and order, kept while other tabs are open. */
export const useConfigListView = () => {
  const context = useContext(ConfigListViewContext);
  if (!context) {
    throw new Error(
      "useConfigListView must be used inside PerformanceUiProvider",
    );
  }
  return context;
};
