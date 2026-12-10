import { Button } from "@deadlock-mods/ui/components/button";
import { Shirt } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import { useWardrobeDialog } from "@/lib/wardrobe-dialog";

interface WardrobeButtonProps {
  /** The hero the wardrobe opens on. */
  hero: string | null;
}

/** Opens the wardrobe on the hero shown, to change skins while the game runs. */
export const WardrobeButton = ({ hero }: WardrobeButtonProps) => {
  const { t } = useTranslation();
  const showWardrobe = useWardrobeDialog((state) => state.show);
  return (
    <Button
      className='h-11'
      icon={<Shirt />}
      onClick={(event) => showWardrobe(event.currentTarget, hero ?? undefined)}
      variant='outline'>
      {t("wardrobe.title")}
    </Button>
  );
};
