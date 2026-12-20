import type { SourceDirectoryEntryDto } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@deadlock-mods/ui/components/empty";
import { Skeleton } from "@deadlock-mods/ui/components/skeleton";
import { MagnifyingGlassIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useBuilderSites } from "@/hooks/use-forge-bridge";
import { useBuilderDirectory } from "@/hooks/use-source-directory";
import { matchesBuilderEntry } from "@/lib/builder-sites";
import { AddBuilderDialog } from "./add-builder-dialog";
import { AddSourceTile } from "./add-source-tile";
import { BuilderCard } from "./builder-card";
import { SourceReportDialog } from "./source-report-dialog";

interface BuilderDirectoryProps {
  search: string;
  onClear: () => void;
}

export const BuilderDirectory = ({
  search,
  onClear,
}: BuilderDirectoryProps) => {
  const { t } = useTranslation();
  const local = useBuilderSites();
  const directory = useBuilderDirectory();
  const [add, setAdd] = useState<{
    entry: SourceDirectoryEntryDto | null;
  } | null>(null);
  const [report, setReport] = useState<SourceDirectoryEntryDto | null>(null);
  if (local.isPending)
    return <Skeleton className='h-80 w-full max-w-sm rounded-xl' />;
  const query = search.trim().toLowerCase();
  const matches = (...terms: string[]) =>
    terms.some((term) => term.toLowerCase().includes(query));
  const remote = directory.data ?? [];
  const installed = (local.data ?? []).filter((site) =>
    matches(site.name, site.id, ...site.origins),
  );
  const available = remote.filter(
    (entry) =>
      !local.data?.some((site) => matchesBuilderEntry(site, entry)) &&
      matches(entry.name, entry.sourceId, entry.origin),
  );

  const { isError, isRefetching, refetch } = local;
  if (
    isError ||
    (query &&
      !installed.length &&
      !available.length &&
      !directory.isPending &&
      !directory.isError)
  ) {
    return (
      <Empty className='py-16'>
        <EmptyHeader>
          <EmptyMedia variant='icon'>
            {isError ? <WarningCircleIcon /> : <MagnifyingGlassIcon />}
          </EmptyMedia>
          <EmptyTitle role='status'>
            {t(isError ? "builders.loadFailed" : "builders.noMatches")}
          </EmptyTitle>
          <Button
            className='mt-4'
            isLoading={isRefetching}
            variant='outline'
            onClick={isError ? () => void refetch() : onClear}>
            {t(isError ? "sourceDirectory.retry" : "builders.clearSearch")}
          </Button>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className='space-y-4'>
      <div className='grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3'>
        {installed.map((site) => (
          <BuilderCard
            key={site.id}
            site={site}
            entry={remote.find((entry) => matchesBuilderEntry(site, entry))}
            onReport={setReport}
          />
        ))}
        {available.map((entry) => (
          <BuilderCard
            key={entry.descriptorUrl}
            entry={entry}
            onReport={setReport}
            onAdd={() => setAdd({ entry })}
          />
        ))}
        {(!query ||
          installed.length + available.length > 0 ||
          directory.isError) && (
          <AddSourceTile
            title={t("builders.addTitle")}
            onClick={() => setAdd({ entry: null })}
          />
        )}
      </div>
      {directory.isError && (
        <div
          className='flex items-center justify-center gap-3 text-muted-foreground text-sm'
          role='alert'>
          {t("builders.directoryUnavailable")}
          <Button
            size='sm'
            variant='outline'
            onClick={() => void directory.refetch()}>
            {t("sourceDirectory.retry")}
          </Button>
        </div>
      )}
      {add && (
        <AddBuilderDialog
          entry={add.entry}
          onAdded={onClear}
          onClose={() => setAdd(null)}
        />
      )}
      {report && (
        <SourceReportDialog
          open
          entryId={report.id}
          name={report.name}
          onOpenChange={(open) => {
            if (!open) setReport(null);
          }}
        />
      )}
    </div>
  );
};
