import type { SourceDirectoryEntryDto } from "@deadlock-mods/shared";
import { findEnrolledSource } from "@/lib/source-directory/utils";
import type { NativeSourceSummary } from "@/types/generated/NativeSourceSummary";
import { AddSourceTile } from "./add-source-tile";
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
  onRetry,
  onClearFilters,
  onAddByUrl,
  onAdd,
  showGameBanana,
}: SourceDirectoryResultsProps) => {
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
      <SourceDirectoryNotice
        entriesCount={entries.length}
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
