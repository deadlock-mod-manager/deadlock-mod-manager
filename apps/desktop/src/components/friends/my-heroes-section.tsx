import { Button } from "@deadlock-mods/ui/components/button";
import { Shirt, Swords } from "@deadlock-mods/ui/icons";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { EditMainHeroesDialog } from "@/components/squads/edit-main-heroes-dialog";
import { usePersistedStore } from "@/lib/store";
import { useWardrobeDialog } from "@/lib/wardrobe-dialog";

/** The heroes the user mains and the skins they show friends on them. */
export const MyHeroesSection = ({ steamId }: { steamId: string }) => {
  const { t } = useTranslation();
  const mainHeroes = usePersistedStore((state) => state.mainHeroes);
  const shareSkins = usePersistedStore((state) => state.shareSkins);
  const showWardrobe = useWardrobeDialog((state) => state.show);
  const [editingMains, setEditingMains] = useState(false);

  return (
    <section aria-labelledby='my-heroes-title' className='flex flex-col gap-3'>
      <div className='flex flex-col gap-1'>
        <h3 className='font-semibold text-sm' id='my-heroes-title'>
          {t("friends.myHeroes.title")}
        </h3>
        <p className='text-muted-foreground text-xs leading-[1.45]'>
          {mainHeroes.length > 0
            ? t("friends.myHeroes.mains", { count: mainHeroes.length })
            : t("friends.myHeroes.noMains")}
          {!shareSkins && ` ${t("friends.myHeroes.notSharing")}`}
        </p>
      </div>
      {mainHeroes.length > 0 && (
        <ul className='flex flex-wrap gap-1.5'>
          {mainHeroes.map((hero) => (
            <li
              className='flex items-center gap-2 rounded-md border bg-foreground/[0.04] py-1 pr-2.5 pl-1 font-medium text-xs'
              key={hero}>
              <HeroIcon
                className='h-7 w-[21px] rounded-[4px]'
                hero={hero}
                variant='card'
              />
              {hero}
            </li>
          ))}
        </ul>
      )}
      <div className='grid grid-cols-2 gap-2'>
        <Button
          icon={<Swords className='size-4' />}
          onClick={() => setEditingMains(true)}
          size='sm'
          variant='outline'>
          {t("friends.myHeroes.editMains")}
        </Button>
        <Button
          icon={<Shirt className='size-4' />}
          onClick={(event) => showWardrobe(event.currentTarget)}
          size='sm'
          variant='outline'>
          {t("friends.myHeroes.wardrobe")}
        </Button>
      </div>
      <EditMainHeroesDialog
        onOpenChange={setEditingMains}
        open={editingMains}
        steamId={steamId}
      />
    </section>
  );
};
