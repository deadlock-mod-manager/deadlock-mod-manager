import { Button } from "@deadlock-mods/ui/components/button";
import { SwordIcon, TShirtIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useWardrobeDialog } from "@/lib/wardrobe-dialog";
import { EditMainHeroesDialog } from "./edit-main-heroes-dialog";
import { squadButtonVariants } from "./squad-button-variants";
import { useSquadsSession } from "./squads-session-context";

const ACTION_BUTTON_CLASS = `${squadButtonVariants({ size: "card", variant: "outline" })} flex-1`;

/** Opens the Wardrobe and the main heroes editor. */
export const SquadsYouCardActions = () => {
  const { t } = useTranslation();
  const { steamId } = useSquadsSession();
  const showWardrobe = useWardrobeDialog((state) => state.show);
  const [mainsOpen, setMainsOpen] = useState(false);

  return (
    <div className='flex gap-2'>
      <Button
        className={ACTION_BUTTON_CLASS}
        icon={<TShirtIcon />}
        onClick={(event) => showWardrobe(event.currentTarget)}
        variant='outline'>
        {t("friends.myHeroes.wardrobe")}
      </Button>
      <Button
        className={ACTION_BUTTON_CLASS}
        icon={<SwordIcon />}
        onClick={() => setMainsOpen(true)}
        variant='outline'>
        {t("friends.myHeroes.editMains")}
      </Button>
      <EditMainHeroesDialog
        onOpenChange={setMainsOpen}
        open={mainsOpen}
        steamId={steamId}
      />
    </div>
  );
};
