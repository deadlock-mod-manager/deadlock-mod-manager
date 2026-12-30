import { Alert, AlertDescription } from "@deadlock-mods/ui/components/alert";
import { Button } from "@deadlock-mods/ui/components/button";
import { WarningCircleIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";
import type { CrashCheck } from "@/hooks/use-crash-check";
import type { ClientModRef, CrashSuspect } from "@/lib/launch-health/types";
import { CrashEvidenceText } from "./crash-evidence-text";
import { DoneLabel } from "./done-label";

type CrashSuspectAlertProps = {
  crashCheck: CrashCheck;
  suspect: CrashSuspect;
  /** The suspect while it can still be disabled in the active profile. */
  enabledMod: ClientModRef | null;
};

export const CrashSuspectAlert = ({
  crashCheck,
  suspect,
  enabledMod,
}: CrashSuspectAlertProps) => {
  const { t } = useTranslation();
  const { evidence, modId } = suspect;

  return (
    <Alert
      aria-labelledby='crash-suspect-heading'
      icon={<WarningCircleIcon weight='fill' />}
      role='region'
      variant={evidence ? "destructive" : "warning"}>
      <div className='min-w-0 flex-1 space-y-2'>
        <div className='flex items-start justify-between gap-3'>
          <div className='min-w-0 space-y-1'>
            <h3 className='font-medium text-xs' id='crash-suspect-heading'>
              {evidence
                ? t("launchHealth.dialog.provenCause")
                : t("launchHealth.dialog.possibleCause")}
            </h3>
            <p className='break-words font-semibold text-base text-foreground leading-snug'>
              {suspect.modName ?? suspect.vpk}
            </p>
          </div>
          {enabledMod ? (
            <Button
              disabled={
                crashCheck.disableMods.isPending || crashCheck.gameRunning
              }
              onClick={() => crashCheck.disableMods.mutate([enabledMod])}
              size='sm'
              variant='outline'>
              {t("launchHealth.actions.disable", { count: 1 })}
            </Button>
          ) : (
            modId &&
            crashCheck.disabledModIds.has(modId) && (
              <DoneLabel>{t("launchHealth.actions.disabled")}</DoneLabel>
            )
          )}
        </div>
        <AlertDescription className='text-foreground/80'>
          {evidence ? (
            <CrashEvidenceText evidence={evidence} />
          ) : (
            t("launchHealth.dialog.possibleCauseHint")
          )}
        </AlertDescription>
        <code className='block break-all font-mono text-foreground/80 text-xs leading-relaxed'>
          {suspect.resourcePath}
        </code>
        {enabledMod && crashCheck.disableFailedFor([enabledMod]) && (
          <InlineMessage
            className='text-xs'
            title={t("launchHealth.toasts.disableFailed")}
          />
        )}
      </div>
    </Alert>
  );
};
