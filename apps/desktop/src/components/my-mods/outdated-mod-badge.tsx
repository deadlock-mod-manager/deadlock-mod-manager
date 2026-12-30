import { Badge } from "@deadlock-mods/ui/components/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { WarningCircleIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { CrashEvidenceText } from "@/components/launch-health/crash-evidence-text";
import type { OutdatedModFinding } from "@/lib/launch-health/types";

export const OutdatedModBadge = ({
  finding,
}: {
  finding: OutdatedModFinding;
}) => {
  const { t } = useTranslation();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge
          className='cursor-help'
          data-testid='outdated-mod-badge'
          tabIndex={0}
          variant='destructive'>
          <WarningCircleIcon aria-hidden='true' weight='fill' />
          {t(
            finding.evidence.kind === "unreadable"
              ? "launchHealth.outdatedMod.damagedBadge"
              : "launchHealth.outdatedMod.badge",
          )}
        </Badge>
      </TooltipTrigger>
      <TooltipContent className='max-w-xs space-y-1.5'>
        <CrashEvidenceText evidence={finding.evidence} />
        <p>{t("launchHealth.outdatedMod.advice")}</p>
      </TooltipContent>
    </Tooltip>
  );
};
