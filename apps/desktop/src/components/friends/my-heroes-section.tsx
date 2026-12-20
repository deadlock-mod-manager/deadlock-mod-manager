import { Button } from "@deadlock-mods/ui/components/button";
import { Swords } from "@deadlock-mods/ui/icons";
import { ArrowRightIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { EditMainHeroesDialog } from "@/components/squads/edit-main-heroes-dialog";
import { MainHeroSkinButtons } from "@/components/squads/main-hero-skin-buttons";
import { useWardrobeAvailable } from "@/components/wardrobe/use-wardrobe-available";
import { heroSkinsPath } from "@/lib/hero-skins-path";
import { usePersistedStore } from "@/lib/store";

/** The heroes the user mains and the skins they show friends on them; skins travel through Squads, which need Steam. */
export const MyHeroesSection = ({ steamId }: { steamId: string | null }) => {
  const { t } = useTranslation();
  const mainHeroes = usePersistedStore((state) => state.mainHeroes);
  const shareSkins = usePersistedStore((state) => state.shareSkins);
  const canPick = useWardrobeAvailable();
  const [editingMains, setEditingMains] = useState(false);

  if (steamId === null) {
    return (
      <p className='text-muted-foreground text-xs leading-[1.45]'>
        {t("friends.myHeroes.noSteam")}
      </p>
    );
  }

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
      <MainHeroSkinButtons canPick={canPick} />
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <Button
          icon={<Swords className='size-4' />}
          onClick={() => setEditingMains(true)}
          size='sm'
          variant='outline'>
          {t("friends.myHeroes.editMains")}
        </Button>
        {canPick && (
          <Button asChild className='gap-1 px-0' size='sm' variant='link'>
            <Link to={heroSkinsPath()}>
              {t("wardrobe.manageSkins")}
              <ArrowRightIcon aria-hidden className='size-3.5' />
            </Link>
          </Button>
        )}
      </div>
      <EditMainHeroesDialog
        onOpenChange={setEditingMains}
        open={editingMains}
        steamId={steamId}
      />
    </section>
  );
};
