import { SearchInput } from "@deadlock-mods/ui/components/search-input";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@deadlock-mods/ui/components/tabs";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SortSelect } from "@/components/mod-browsing/sort-select";
import { AddModSourceDialog } from "@/components/settings/add-mod-source-dialog";
import PageTitle from "@/components/shared/page-title";
import { BuilderDirectory } from "@/components/source-directory/builder-directory";
import { ContentTypeSelect } from "@/components/source-directory/content-type-select";
import { SourceDirectoryResults } from "@/components/source-directory/source-directory-results";
import { useNativeSources } from "@/lib/mod-sources";
import { SOURCE_DIRECTORY_SORTS } from "@/lib/source-directory/constants";
import type { SourceDirectorySort } from "@/lib/source-directory/types";
import {
  filterSourceDirectory,
  matchesGameBanana,
  presentContentTypes,
  sortSourceDirectory,
  unlistedEnrolledSources,
} from "@/lib/source-directory/utils";
import { useSourceDirectory } from "@/hooks/use-source-directory";

const ModSources = () => {
  const { t } = useTranslation();
  const directory = useSourceDirectory();
  const enrolled = useNativeSources();
  const [section, setSection] = useState("sources");
  const builders = section === "builders";
  const searchLabel = t(
    builders ? "builders.search" : "sourceDirectory.search",
  );
  const [search, setSearch] = useState("");
  const [contentType, setContentType] = useState<string | null>(null);
  const [sort, setSort] = useState<SourceDirectorySort>("recently updated");
  const [addRequest, setAddRequest] = useState<{
    url?: string;
    sourceId?: string;
  } | null>(null);

  const allEntries = directory.data ?? [];
  const entries = sortSourceDirectory(
    filterSourceDirectory(allEntries, { search, contentType }),
    sort,
  );

  return (
    <Tabs
      className='flex h-full min-h-0 w-full flex-col px-4'
      value={section}
      onValueChange={(value) => {
        setSection(value);
        setSearch("");
      }}>
      <PageTitle
        subtitle={t(
          builders ? "builders.subtitle" : "sourceDirectory.subtitle",
        )}
        title={t("navigation.modSources")}
      />
      <div className='flex shrink-0 flex-wrap items-center gap-2 pt-3 pb-4'>
        <TabsList aria-label={t("navigation.modSources")} className='mr-auto'>
          <TabsTrigger value='sources'>{t("builders.catalogs")}</TabsTrigger>
          <TabsTrigger value='builders'>{t("builders.title")}</TabsTrigger>
        </TabsList>
        <div className='w-full sm:w-64'>
          <SearchInput
            aria-label={searchLabel}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={searchLabel}
            value={search}
          />
        </div>
        {!builders && (
          <>
            <ContentTypeSelect
              onChange={setContentType}
              types={presentContentTypes(allEntries)}
              value={contentType}
            />
            <SortSelect
              onChange={setSort}
              options={SOURCE_DIRECTORY_SORTS}
              value={sort}
            />
          </>
        )}
      </div>
      <TabsContent
        className='mt-0 min-h-0 flex-1 overflow-y-auto pb-4'
        value='builders'>
        <BuilderDirectory search={search} onClear={() => setSearch("")} />
      </TabsContent>
      <TabsContent
        className='mt-0 min-h-0 flex-1 overflow-y-auto pb-4'
        value='sources'>
        <SourceDirectoryResults
          enrolledSources={enrolled.data}
          unlistedSources={unlistedEnrolledSources(
            enrolled.data ?? [],
            allEntries,
            { search, contentType },
          )}
          entries={entries}
          isError={directory.isError}
          isPending={directory.isPending}
          isRefetching={directory.isRefetching}
          onAdd={(entry) =>
            setAddRequest({
              url: entry.descriptorUrl,
              sourceId: entry.sourceId,
            })
          }
          onAddByUrl={() => setAddRequest({})}
          onClearFilters={() => {
            setSearch("");
            setContentType(null);
          }}
          onRetry={() => void directory.refetch()}
          showGameBanana={matchesGameBanana(search)}
          totalCount={allEntries.length}
        />
      </TabsContent>
      {addRequest && (
        <AddModSourceDialog
          expectedSourceId={addRequest.sourceId}
          initialUrl={addRequest.url}
          mismatchMessage={t("sourceDirectory.sourceMismatch")}
          onOpenChange={(open) => {
            if (!open) setAddRequest(null);
          }}
          open
        />
      )}
    </Tabs>
  );
};

export default ModSources;
