import { useTranslation } from "react-i18next";
import type { RitualHeroLook } from "@/lib/ritual/story";
import type { RitualFormat } from "@/lib/ritual/story-export";
import { RitualChoice } from "./ritual-choice";

const FORMATS: RitualFormat[] = ["wide", "tall"];
const HERO_LOOKS: RitualHeroLook[] = ["portrait", "worn", "default"];

/** How the story is saved: its shape, and the hero as their card or a 3D render. */
export const RitualSaveSettings = ({
  format,
  onFormatChange,
  heroLook,
  onHeroLookChange,
  enabled3d,
  disabled,
}: {
  format: RitualFormat;
  onFormatChange: (format: RitualFormat) => void;
  heroLook: RitualHeroLook;
  onHeroLookChange: (look: RitualHeroLook) => void;
  /** The 3D looks decode a model, which is what turning 3D previews off avoids. */
  enabled3d: boolean;
  disabled: boolean;
}) => {
  const { t } = useTranslation();
  return (
    <div className='flex flex-wrap items-center justify-center gap-x-4 gap-y-2'>
      <RitualChoice
        disabled={disabled}
        id='ritual-format'
        label={t("ritual.story.format")}
        onChange={onFormatChange}
        options={FORMATS.map((option) => ({
          value: option,
          label: t(`ritual.story.${option}`),
        }))}
        value={format}
      />
      <RitualChoice
        disabled={disabled}
        id='ritual-hero-look'
        label={t("ritual.story.heroLook")}
        onChange={onHeroLookChange}
        options={HERO_LOOKS.map((option) => ({
          value: option,
          label: t(`ritual.story.heroLooks.${option}`),
          hint: t(`ritual.story.heroLooks.${option}Hint`),
          disabled: option !== "portrait" && !enabled3d,
        }))}
        value={heroLook}
      />
      {!enabled3d && (
        <p className='text-muted-foreground text-xs'>
          {t("ritual.story.heroLooks.needs3d")}
        </p>
      )}
    </div>
  );
};
