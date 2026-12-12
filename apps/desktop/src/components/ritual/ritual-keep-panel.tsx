import { Button } from "@deadlock-mods/ui/components/button";
import { ArrowCounterClockwiseIcon, ImagesIcon } from "@phosphor-icons/react";
import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { RitualSaveSettings } from "./ritual-save-settings";
import { RitualVideoMenu } from "./ritual-video-menu";

/** At the end of the story: how to save it, then every page or a video. */
export const RitualKeepPanel = ({
  settings,
  busy,
  filmingLabel,
  filmingPending,
  onSaveAll,
  onFilm,
  onRecord,
  onCancelFilm,
  onReplay,
}: {
  settings: Omit<ComponentProps<typeof RitualSaveSettings>, "disabled">;
  busy: boolean;
  filmingLabel: string;
  filmingPending: boolean;
  onSaveAll: () => void;
  onFilm: ComponentProps<typeof RitualVideoMenu>["onFilm"];
  onRecord: () => void;
  onCancelFilm: () => void;
  onReplay: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <div className='flex flex-col items-center gap-3 rounded-xl border bg-card px-5 py-3 shadow-lg'>
      <p className='font-primary text-lg text-primary'>
        {t("ritual.story.keep")}
      </p>
      <RitualSaveSettings {...settings} disabled={busy} />
      <div className='flex items-center gap-2'>
        <Button onClick={onReplay} size='sm' variant='ghost'>
          <ArrowCounterClockwiseIcon />
          {t("ritual.story.replay")}
        </Button>
        <Button disabled={busy} onClick={onSaveAll} size='sm' variant='outline'>
          <ImagesIcon />
          {t("ritual.story.saveAll")}
        </Button>
        <RitualVideoMenu
          disabled={busy}
          label={filmingPending ? filmingLabel : undefined}
          onFilm={onFilm}
          onRecord={onRecord}
        />
        {filmingPending && (
          <Button onClick={onCancelFilm} size='sm' variant='ghost'>
            {t("ritual.story.cancel")}
          </Button>
        )}
      </div>
    </div>
  );
};
