import { Button } from "@deadlock-mods/ui/components/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { RefreshCw } from "@deadlock-mods/ui/icons";
import { formatDistanceToNow } from "date-fns";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

interface StatsFreshnessProps {
  fetchedAt: number | null;
  isStale: boolean;
  isRefreshing: boolean;
  canRefresh: boolean;
  onRefresh: () => void;
}

export const StatsFreshness = ({
  fetchedAt,
  isStale,
  isRefreshing,
  canRefresh,
  onRefresh,
}: StatsFreshnessProps) => {
  const { t } = useTranslation();

  return (
    <div className='flex items-center gap-1'>
      {fetchedAt !== null && (
        <span className='whitespace-nowrap text-muted-foreground text-xs'>
          {t(isStale ? "stats.offlineData" : "stats.updated", {
            ago: formatDistanceToNow(fetchedAt, { addSuffix: true }),
          })}
        </span>
      )}
      <Tooltip>
        {/* A disabled button swallows pointer events, so the cooldown
            explanation would never appear without this wrapper. */}
        <TooltipTrigger asChild>
          <span className='inline-flex'>
            <Button
              aria-label={t("stats.refresh")}
              className='h-6 w-6 text-muted-foreground hover:text-foreground'
              disabled={!canRefresh || isRefreshing}
              onClick={onRefresh}
              size='icon'
              variant='ghost'>
              <RefreshCw
                className={cn(
                  "h-3.5 w-3.5",
                  isRefreshing && "motion-safe:animate-spin",
                )}
              />
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent>
          {canRefresh ? t("stats.refreshHint") : t("stats.refreshCooldown")}
        </TooltipContent>
      </Tooltip>
    </div>
  );
};
