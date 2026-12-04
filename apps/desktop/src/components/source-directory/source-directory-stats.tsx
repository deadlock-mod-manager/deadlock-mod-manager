import type { SourceDirectoryEntryDto } from "@deadlock-mods/shared";
import { ClockIcon, StackIcon, UsersIcon } from "@phosphor-icons/react";
import { formatDistanceToNow } from "date-fns";
import { useTranslation } from "react-i18next";
import { formatCompact } from "@/lib/stats/format";

type SourceDirectoryStatsProps = {
  entry: Pick<
    SourceDirectoryEntryDto,
    "modCount" | "addCount" | "lastCatalogChangeAt"
  >;
};

export const SourceDirectoryStats = ({ entry }: SourceDirectoryStatsProps) => {
  const { t } = useTranslation();
  return (
    <ul className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs'>
      <li className='flex items-center gap-1'>
        <StackIcon aria-hidden className='size-3.5' />
        {t("sourceDirectory.modCount", { count: entry.modCount })}
      </li>
      {entry.addCount > 0 && (
        <li
          className='flex items-center gap-1'
          title={t("sourceDirectory.addedBy", { count: entry.addCount })}>
          <UsersIcon aria-hidden className='size-3.5' />
          <span className='sr-only'>
            {t("sourceDirectory.addedBy", { count: entry.addCount })}
          </span>
          <span aria-hidden>{formatCompact(entry.addCount)}</span>
        </li>
      )}
      {entry.lastCatalogChangeAt && (
        <li className='flex items-center gap-1'>
          <ClockIcon aria-hidden className='size-3.5' />
          {formatDistanceToNow(new Date(entry.lastCatalogChangeAt), {
            addSuffix: true,
          })}
        </li>
      )}
    </ul>
  );
};
