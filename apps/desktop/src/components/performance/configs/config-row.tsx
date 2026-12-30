import { TableCell, TableRow } from "@deadlock-mods/ui/components/table";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ShownTier } from "@/lib/performance/scale";
import { cn } from "@/lib/utils";
import { usePerformanceUi } from "../performance-context";

type ConfigRowProps = {
  configId: string;
  /** The config whose details the row opens, when it isn't the row's own. */
  detailsId?: string;
  active: boolean;
  tier: ShownTier | null;
  name: string;
  author?: string;
  badge?: string;
  /** Quiet fact after the author, such as a download count. */
  note?: string;
  description: string;
  updated: string;
  actions: ReactNode;
};

/** One config. The name's button covers the whole row and opens the details. */
export const ConfigRow = ({
  configId,
  detailsId = configId,
  active,
  tier,
  name,
  author,
  badge,
  note,
  description,
  updated,
  actions,
}: ConfigRowProps) => {
  const { t } = useTranslation();
  const { openDetails } = usePerformanceUi();
  return (
    <TableRow
      className={cn("relative", active ? "bg-card" : "hover:bg-secondary/40")}
      data-config-id={configId}>
      <TableCell className='py-2.5 pl-3'>
        <div className='flex min-w-0 items-baseline gap-2'>
          <h3 className='min-w-0 font-semibold' title={name}>
            <button
              aria-haspopup='dialog'
              className='block max-w-full truncate after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring'
              onClick={() => openDetails(detailsId)}
              type='button'>
              {name}
            </button>
          </h3>
          {author && (
            <span
              className='min-w-0 shrink-[999] truncate text-muted-foreground text-xs'
              title={author}>
              {t("performance.configs.by", { author })}
            </span>
          )}
          {note && (
            <span className='hidden shrink-0 text-muted-foreground text-xs xl:inline'>
              {note}
            </span>
          )}
          {badge && (
            <span className='shrink-0 font-medium text-primary text-xs'>
              {badge}
            </span>
          )}
        </div>
        <p className='line-clamp-2 text-pretty text-muted-foreground'>
          {description}
        </p>
      </TableCell>
      <TableCell className='hidden truncate font-medium md:table-cell'>
        {tier ? (
          t(`performance.tiers.${tier}.label`)
        ) : (
          <span className='font-normal text-muted-foreground'>
            {t("performance.configs.notRated")}
          </span>
        )}
      </TableCell>
      <TableCell className='hidden truncate text-muted-foreground lg:table-cell'>
        {updated}
      </TableCell>
      <TableCell className='pr-3'>
        <div className='relative flex flex-wrap items-center justify-end gap-1.5'>
          {actions}
        </div>
      </TableCell>
    </TableRow>
  );
};
