import { Badge } from "@deadlock-mods/ui/components/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { useTranslation } from "react-i18next";
import { toIsoString } from "@/lib/launch-health/client-fingerprint";
import { useRecentCrashReport } from "@/lib/launch-health/crash-suspect";
import { modFilesChanged } from "@/lib/launch-health/evaluate";
import { usePersistedStore } from "@/lib/store";
import { ModStatus } from "@/types/mods";

export function CrashSuspectBadge({ modId }: { modId: string }) {
  const { t } = useTranslation();
  const report = useRecentCrashReport((state) => state.report);
  const isSuspect = report?.crashSuspect?.modId === modId;
  const profileId = usePersistedStore((state) =>
    isSuspect ? state.activeProfileId : null,
  );
  const enabled = usePersistedStore((state) =>
    isSuspect ? state.isModEnabledInCurrentProfile(modId) : false,
  );
  const mod = usePersistedStore((state) =>
    isSuspect
      ? state.localMods.find((item) => item.remoteId === modId)
      : undefined,
  );
  if (!isSuspect || !report?.crashSuspect) return null;
  const atCrash = report.fingerprint.client?.mods.find(
    (item) => item.remoteId === modId,
  );
  if (
    report.fingerprint.client?.profileId !== profileId ||
    !mod ||
    mod.status !== ModStatus.Installed ||
    !enabled ||
    !atCrash ||
    // An update or reinstall since the crash replaced the files it named
    modFilesChanged(atCrash, {
      ...atCrash,
      downloadedAt: toIsoString(mod.downloadedAt),
      variant: mod.activeVariantArchive ?? null,
    })
  )
    return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge
          tabIndex={0}
          variant='outline'
          className='border-amber-500/50 bg-background/95 text-amber-600 dark:text-amber-400'>
          {t("launchHealth.dialog.possibleCauseBadge")}
        </Badge>
      </TooltipTrigger>
      <TooltipContent>{report.crashSuspect.resourcePath}</TooltipContent>
    </Tooltip>
  );
}
