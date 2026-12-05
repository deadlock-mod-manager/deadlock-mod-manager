import type { SourceDirectoryEntryDto } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  ArrowLeftIcon,
  ArrowSquareOutIcon,
  CheckCircleIcon,
  ClockIcon,
  FlagIcon,
  PlusIcon,
  StackIcon,
  UsersIcon,
} from "@phosphor-icons/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { formatDistanceToNow } from "date-fns";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import logger from "@/lib/logger";
import { isHttpsUrl, sourceHost } from "@/lib/source-directory/utils";
import { formatCompact } from "@/lib/stats/format";
import type { NativeSourceSummary } from "@/types/generated/NativeSourceSummary";
import { SourceDirectoryIcon } from "./source-directory-icon";
import { SourceReportDialog } from "./source-report-dialog";
import { VerifiedBadge } from "./verified-badge";

interface SourcePageHeaderProps {
  entry: SourceDirectoryEntryDto;
  enrolled: NativeSourceSummary | undefined;
  onAdd: () => void;
}

export const SourcePageHeader = ({
  entry,
  enrolled,
  onAdd,
}: SourcePageHeaderProps) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [reporting, setReporting] = useState(false);
  const site = isHttpsUrl(entry.homepageUrl) ? entry.homepageUrl : entry.origin;
  const openSite = () =>
    openUrl(site).catch((error) =>
      logger.withError(error).warn("Failed to open source website"),
    );

  return (
    <header className='space-y-4'>
      <nav
        aria-label={t("sourceDirectory.breadcrumb")}
        className='flex items-center gap-2 text-muted-foreground text-sm'>
        <Link
          className='flex items-center gap-1.5 hover:text-foreground'
          to='/sources'>
          <ArrowLeftIcon aria-hidden className='size-3.5' />
          {t("navigation.modSources")}
        </Link>
        <span aria-hidden>/</span>
        <span aria-current='page' className='truncate text-foreground'>
          {entry.name}
        </span>
      </nav>
      <div className='flex flex-wrap items-start gap-4'>
        <SourceDirectoryIcon
          className='size-14 text-2xl'
          iconUrl={entry.iconUrl}
          name={entry.name}
        />
        <div className='min-w-0 flex-1 space-y-2'>
          <div className='flex flex-wrap items-center gap-3'>
            <h1 className='font-bold text-2xl'>{entry.name}</h1>
            {entry.reviewState === "approved" && <VerifiedBadge />}
          </div>
          <button
            className='flex items-center gap-1.5 text-muted-foreground text-sm hover:text-foreground'
            onClick={openSite}
            type='button'>
            {sourceHost(entry.origin)}
            <ArrowSquareOutIcon aria-hidden className='size-3.5' />
          </button>
          {entry.description && (
            <p className='max-w-3xl text-sm'>{entry.description}</p>
          )}
          <ul className='flex flex-wrap items-center gap-x-5 gap-y-1 text-muted-foreground text-sm'>
            <li className='flex items-center gap-1.5'>
              <StackIcon aria-hidden className='size-4' />
              {t("sourceDirectory.modCount", { count: entry.modCount })}
            </li>
            <li className='flex items-center gap-1.5'>
              <UsersIcon aria-hidden className='size-4' />
              {t("sourceDirectory.addedByPlayers", {
                count: entry.addCount,
                formatted: formatCompact(entry.addCount),
              })}
            </li>
            {entry.lastCatalogChangeAt && (
              <li className='flex items-center gap-1.5'>
                <ClockIcon aria-hidden className='size-4' />
                {t("sourceDirectory.updated", {
                  when: formatDistanceToNow(
                    new Date(entry.lastCatalogChangeAt),
                    { addSuffix: true },
                  ),
                })}
              </li>
            )}
          </ul>
        </div>
        <div className='flex items-center gap-2'>
          <Button onClick={() => setReporting(true)} variant='ghost'>
            <FlagIcon aria-hidden />
            {t("sourceDirectory.report")}
          </Button>
          {enrolled ? (
            <>
              <span className='flex items-center gap-1.5 px-2 font-medium text-emerald-400 text-sm'>
                <CheckCircleIcon aria-hidden className='size-4' />
                {t("sourceDirectory.added")}
              </span>
              <Button
                onClick={() => navigate(`/mods?source=${enrolled.key}`)}
                variant='outline'>
                {t("sourceDirectory.openInStore")}
              </Button>
            </>
          ) : (
            <Button onClick={onAdd}>
              <PlusIcon aria-hidden />
              {t("sourceDirectory.addSource")}
            </Button>
          )}
        </div>
      </div>
      {reporting && (
        <SourceReportDialog
          entryId={entry.id}
          name={entry.name}
          onOpenChange={setReporting}
          open
        />
      )}
    </header>
  );
};
