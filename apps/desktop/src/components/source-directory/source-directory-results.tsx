import type { SourceDirectoryEntryDto } from "@deadlock-mods/shared";
import { useTranslation } from "react-i18next";
import { findEnrolledSource } from "@/lib/source-directory/utils";
import type { NativeSourceSummary } from "@/types/generated/NativeSourceSummary";
import { AddSourceTile } from "./add-source-tile";
import { EnrolledSourceCard } from "./enrolled-source-card";
import { GameBananaSourceCard } from "./gamebanana-source-card";
import { SourceDirectoryCard } from "./source-directory-card";
import { SourceDirectoryNotice } from "./source-directory-notice";
import { SourceDirectorySkeleton } from "./source-directory-skeleton";

interface SourceDirectoryResultsProps {
  isPending: boolean;
  isError: boolean;
  isRefetching: boolean;
  totalCount: number;
  entries: SourceDirectoryEntryDto[];
  enrolledSources: NativeSourceSummary[] | undefined;
  unlistedSources: NativeSourceSummary[];
  onRetry: () => void;
  onClearFilters: () => void;
  onAddByUrl: () => void;
  onAdd: (entry: SourceDirectoryEntryDto) => void;
  showGameBanana: boolean;
}

export const SourceDirectoryResults = ({
  isPending,
  isError,
  isRefetching,
  totalCount,
  entries,
  enrolledSources,
  unlistedSources,
  onRetry,
  onClearFilters,
  onAddByUrl,
  onAdd,
  showGameBanana,
}: SourceDirectoryResultsProps) => {
  const { t } = useTranslation();
  if (isPending) return <SourceDirectorySkeleton />;

  return (
    <div className='space-y-4'>
      {(showGameBanana || entries.length > 0) && (
        <div className='grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3'>
          {showGameBanana && <GameBananaSourceCard />}
          {entries.map((entry) => (
            <SourceDirectoryCard
              added={!!findEnrolledSource(entry, enrolledSources)}
              entry={entry}
              key={entry.id}
              onAdd={() => onAdd(entry)}
            />
          ))}
          <AddSourceTile onClick={onAddByUrl} />
        </div>
      )}
      {unlistedSources.length > 0 && (
        <section className='space-y-3'>
          <div>
            <h2 className='font-semibold'>
              {t("sourceDirectory.addedByYouTitle")}
            </h2>
            <p className='text-muted-foreground text-sm'>
              {t("sourceDirectory.addedByYouDescription")}
            </p>
          </div>
          <div className='grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3'>
            {unlistedSources.map((source) => (
              <EnrolledSourceCard key={source.key} source={source} />
            ))}
          </div>
        </section>
      )}
      <SourceDirectoryNotice
        entriesCount={entries.length + unlistedSources.length}
        isError={isError}
        isRefetching={isRefetching}
        onAddByUrl={onAddByUrl}
        onClearFilters={onClearFilters}
        onRetry={onRetry}
        showGameBanana={showGameBanana}
        totalCount={totalCount}
      />
    </div>
  );
};
