import { Button } from "@deadlock-mods/ui/components/button";
import { useTranslation } from "react-i18next";

/** What to do before the story plays full screen for the user's own screen recorder. */
export const RitualRecordIntro = ({
  onStart,
  onCancel,
}: {
  onStart: () => void;
  onCancel: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <div className='flex max-w-md flex-col gap-4 text-sm'>
      <h2 className='font-primary text-2xl'>
        {t("ritual.story.record.title")}
      </h2>
      <ol className='flex list-decimal flex-col gap-2 pl-5 text-muted-foreground'>
        <li>{t("ritual.story.record.stepRecorder")}</li>
        <li>{t("ritual.story.record.stepStart")}</li>
        <li>{t("ritual.story.record.stepStop")}</li>
      </ol>
      <p className='text-muted-foreground text-xs'>
        {t("ritual.story.record.sharpness")}
      </p>
      <div className='flex gap-2'>
        <Button onClick={onStart}>{t("ritual.story.record.start")}</Button>
        <Button onClick={onCancel} variant='ghost'>
          {t("ritual.story.cancel")}
        </Button>
      </div>
    </div>
  );
};
