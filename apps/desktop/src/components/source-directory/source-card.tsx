import { Card } from "@deadlock-mods/ui/components/card";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { type SourceCardEntry, sourceHost } from "@/lib/source-directory/utils";
import { ContentTypeTags } from "./content-type-tags";
import { SourceDirectoryIcon } from "./source-directory-icon";
import { SourceDirectoryStats } from "./source-directory-stats";
import { SourcePreviewStrip } from "./source-preview-strip";

interface SourceCardProps {
  entry: SourceCardEntry;
  to: string;
  label: string;
  badge?: ReactNode;
  action: ReactNode;
}

export const SourceCard = ({
  entry,
  to,
  label,
  badge,
  action,
}: SourceCardProps) => (
  <Card className='group flex h-full flex-col overflow-hidden shadow-none transition-colors hover:border-foreground/25'>
    <Link
      aria-label={label}
      className='flex flex-1 flex-col focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset'
      to={to}>
      <SourcePreviewStrip urls={entry.previewImageUrls} />
      <div className='flex flex-1 flex-col gap-3 px-4 pb-4'>
        <div className='flex min-w-0 items-start gap-3'>
          <SourceDirectoryIcon
            className='-mt-6 relative size-12 bg-card ring-4 ring-card'
            iconUrl={entry.iconUrl}
            name={entry.name}
          />
          <div className='min-w-0 space-y-0.5 pt-1.5'>
            <p className='truncate font-semibold' title={entry.name}>
              {entry.name}
            </p>
            <p className='flex min-w-0 items-center gap-2 text-muted-foreground text-xs'>
              <span className='truncate'>{sourceHost(entry.origin)}</span>
              {badge}
            </p>
          </div>
        </div>
        {entry.description && (
          <p className='line-clamp-2 text-muted-foreground text-sm'>
            {entry.description}
          </p>
        )}
        <ContentTypeTags ids={entry.contentTypes} />
      </div>
    </Link>
    <div className='flex items-center justify-between gap-3 px-4 pb-4'>
      <SourceDirectoryStats entry={entry} />
      {action}
    </div>
  </Card>
);
