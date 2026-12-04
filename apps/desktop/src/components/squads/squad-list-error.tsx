import { Button } from "@deadlock-mods/ui/components/button";
import { useTranslation } from "react-i18next";
import type { SquadErrorKind } from "@/lib/squads/squads-api";

type SquadListErrorProps = {
  kind: SquadErrorKind;
  onRetry: () => void;
};

export const SquadListError = ({ kind, onRetry }: SquadListErrorProps) => {
  const { t } = useTranslation();

  return (
    <div
      className='flex flex-col items-start gap-3 rounded-lg border border-destructive/50 p-4'
      role='alert'>
      <p className='text-sm'>{t(`squads.listErrors.${kind}`)}</p>
      {kind !== "unauthorized" && (
        <Button onClick={onRetry} size='sm' variant='outline'>
          {t("squads.list.retry")}
        </Button>
      )}
    </div>
  );
};
