import { Button } from "@deadlock-mods/ui/components/button";
import { SwordIcon, TShirtIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { heroSkinsPath } from "@/lib/hero-skins-path";
import { EditMainHeroesDialog } from "./edit-main-heroes-dialog";
import { squadButtonVariants } from "./squad-button-variants";
import { useSquadsSession } from "./squads-session-context";

const ACTION_BUTTON_CLASS = `${squadButtonVariants({ size: "card", variant: "outline" })} flex-1`;

export const SquadsYouCardActions = () => {
  const { t } = useTranslation();
  const { steamId } = useSquadsSession();
  const [mainsOpen, setMainsOpen] = useState(false);

  return (
    <div className='flex flex-wrap gap-2'>
      <Button asChild className={ACTION_BUTTON_CLASS} variant='outline'>
        <Link to={heroSkinsPath()}>
          <TShirtIcon aria-hidden />
          {t("wardrobe.manageSkins")}
        </Link>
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
