import type { ModDto } from "@deadlock-mods/shared";
import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { getModCategoryLabelKey, ModCategory } from "@/lib/constants";

const LABEL_LINE_CLASS =
  "flex items-center gap-1 text-[11px] text-muted-foreground leading-[1.33]";

/** A skin is named by its hero; anything else by its category, even when it names a hero. */
export const SquadPickModLabel = ({ mod }: { mod: ModDto }) => {
  const { t } = useTranslation();
  if (mod.category === ModCategory.SKINS && mod.hero) {
    return (
      <p className={LABEL_LINE_CLASS}>
        <HeroIcon className='size-3.5 shrink-0' hero={mod.hero} />
        {mod.hero}
      </p>
    );
  }
  const categoryKey = getModCategoryLabelKey(mod.category);
  return categoryKey ? (
    <p className={LABEL_LINE_CLASS}>{t(`modCategories.${categoryKey}`)}</p>
  ) : null;
};
