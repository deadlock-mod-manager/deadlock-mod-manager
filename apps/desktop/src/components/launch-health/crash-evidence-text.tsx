import { useTranslation } from "react-i18next";
import type { CrashEvidence } from "@/lib/launch-health/types";

export const CrashEvidenceText = ({
  evidence,
}: {
  evidence: CrashEvidence;
}) => {
  const { t } = useTranslation();
  return (
    <p className='text-pretty break-words'>
      {t(`launchHealth.outdatedMod.evidence.${evidence.kind}`, evidence)}
    </p>
  );
};
