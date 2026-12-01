import type { ModDto } from "@deadlock-mods/shared";
import { Badge } from "@deadlock-mods/ui/components/badge";
import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { getModCategoryLabelKey, ModCategory } from "@/lib/constants";

/** A skin is named by its hero; anything else by its category, even when it names a hero. */
export const SquadPickModLabel = ({ mod }: { mod: ModDto }) => {
  const { t } = useTranslation();
  if (mod.category === ModCategory.SKINS && mod.hero) {
    return (
      <Badge className='gap-1' variant='outline'>
        <HeroIcon className='h-4 w-4' hero={mod.hero} />
        {mod.hero}
      </Badge>
    );
  }
  const categoryKey = getModCategoryLabelKey(mod.category);
  return categoryKey ? (
    <Badge variant='outline'>{t(`modCategories.${categoryKey}`)}</Badge>
  ) : null;
};
