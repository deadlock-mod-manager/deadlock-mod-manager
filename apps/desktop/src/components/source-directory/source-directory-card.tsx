import type { SourceDirectoryEntryDto } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { Card } from "@deadlock-mods/ui/components/card";
import { cn } from "@deadlock-mods/ui/lib/utils";
import { CheckCircleIcon, PlusIcon } from "@phosphor-icons/react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { sourceHost } from "@/lib/source-directory/utils";
import { ContentTypeTags } from "./content-type-tags";
import { SourceDirectoryIcon } from "./source-directory-icon";
import { SourceDirectoryStats } from "./source-directory-stats";
import { SourcePreviewStrip } from "./source-preview-strip";
import { VerifiedBadge } from "./verified-badge";

interface SourceDirectoryCardProps {
  entry: SourceDirectoryEntryDto;
  added: boolean;
  onAdd: () => void;
}

export const SourceDirectoryCard = ({
  entry,
  added,
  onAdd,
}: SourceDirectoryCardProps) => {
  const { t } = useTranslation();
  const addedOnMount = useRef(added);
  return (
    <Card className='group flex h-full flex-col overflow-hidden shadow-none transition-colors hover:border-foreground/25'>
      <Link
        aria-label={t("sourceDirectory.openSource", { name: entry.name })}
        className='flex flex-1 flex-col focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset'
        draggable='false'
        to={`/sources/${encodeURIComponent(entry.id)}`}>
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
                {entry.reviewState === "approved" && <VerifiedBadge />}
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
        {added ? (
          <span
            className={cn(
              "flex shrink-0 items-center gap-1.5 font-medium text-emerald-400 text-sm",
              !addedOnMount.current &&
                "motion-safe:fade-in motion-safe:zoom-in-75 motion-safe:animate-in motion-safe:duration-300 motion-safe:ease-[var(--ease-dmm-smooth)]",
            )}>
            <CheckCircleIcon aria-hidden className='size-4' weight='fill' />
            {t("sourceDirectory.added")}
          </span>
        ) : (
          <Button
            aria-label={t("sourceDirectory.addNamed", { name: entry.name })}
            className='shrink-0'
            onClick={onAdd}
            size='sm'>
            <PlusIcon aria-hidden />
            {t("sourceDirectory.add")}
          </Button>
        )}
      </div>
    </Card>
  );
};
