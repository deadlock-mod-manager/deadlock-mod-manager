import { Alert, AlertDescription } from "@deadlock-mods/ui/components/alert";
import { WarningCircleIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { CrashEvidenceText } from "@/components/launch-health/crash-evidence-text";
import { useOutdatedMod } from "@/hooks/use-outdated-mod";
import type { LocalMod } from "@/types/mods";

export const OutdatedModAlert = ({ mod }: { mod: LocalMod }) => {
  const { t } = useTranslation();
  const finding = useOutdatedMod(mod);
  if (!finding) return null;
  return (
    <Alert
      className='mb-4'
      icon={<WarningCircleIcon weight='fill' />}
      variant='destructive'>
      <AlertDescription className='min-w-0 space-y-1 text-foreground'>
        <p className='font-medium'>
          {t(
            finding.evidence.kind === "unreadable"
              ? "launchHealth.outdatedMod.damagedTitle"
              : "launchHealth.outdatedMod.title",
          )}
        </p>
        <CrashEvidenceText evidence={finding.evidence} />
        <p>{t("launchHealth.outdatedMod.advice")}</p>
      </AlertDescription>
    </Alert>
  );
};
