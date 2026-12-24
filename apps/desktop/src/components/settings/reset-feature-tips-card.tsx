import { Button } from "@deadlock-mods/ui/components/button";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";
import { usePersistedStore } from "@/lib/store";

export const ResetFeatureTipsCard = () => {
  const { t } = useTranslation();
  const resetFeatureHints = usePersistedStore((s) => s.resetFeatureHints);
  const [wasReset, setWasReset] = useState(false);

  return (
    <div className='rounded-lg border border-border/50 bg-card/50 p-4 sm:col-span-2'>
      <div className='flex flex-col gap-2'>
        <h3 className='font-semibold text-primary'>
          {t("about.resetFeatureTips")}
        </h3>
        <p className='text-muted-foreground text-sm'>
          {t("about.resetFeatureTipsDescription")}
        </p>
        <div className='mt-2 flex flex-wrap items-center gap-3'>
          <Button
            className='w-fit'
            onClick={() => {
              resetFeatureHints();
              setWasReset(true);
            }}
            size='sm'
            variant='outline'>
            {t("about.resetFeatureTips")}
          </Button>
          {wasReset && (
            <InlineMessage
              title={t("about.resetFeatureTipsSuccess")}
              tone='note'
            />
          )}
        </div>
      </div>
    </div>
  );
};
