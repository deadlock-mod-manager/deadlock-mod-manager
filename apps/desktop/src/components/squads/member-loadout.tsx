import type { Loadout } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { skinsNeedingFileChoice } from "@/lib/squads/file-choice";
import { useNeedsFileChoice } from "@/lib/squads/reception";
import { useModNames } from "@/lib/squads/use-mod-names";
import { usePersistedStore } from "@/lib/store";
import { useWardrobeDialog } from "@/lib/wardrobe-dialog";
import { ChooseSharedVariantButton } from "./choose-shared-variant-button";
import { MemberSkinDownload } from "./member-skin-download";

const LINK_CLASS =
  "shrink-0 text-muted-foreground text-xs underline-offset-4 hover:text-foreground hover:underline";

type MemberLoadoutProps = {
  loadout: Loadout;
  /** Opens the wardrobe on each hero from its row: the user's own loadout. */
  canChangeSkins?: boolean;
};

export const MemberLoadout = ({
  loadout,
  canChangeSkins = false,
}: MemberLoadoutProps) => {
  const { t } = useTranslation();
  const showWardrobe = useWardrobeDialog((s) => s.show);
  const needsFileChoice = useNeedsFileChoice((state) => state.mods);
  const localMods = usePersistedStore((state) => state.localMods);
  const heroes = loadout.heroes
    .map((hero) => ({
      heroKey: hero.heroKey,
      skins: hero.mods.filter((mod) => mod.submissionType !== "sound"),
    }))
    .filter((hero) => hero.skins.length > 0);
  const modName = useModNames(
    heroes.flatMap((hero) => hero.skins.map((mod) => mod.remoteId)),
  );

  if (heroes.length === 0) {
    return (
      <p className='text-muted-foreground text-sm'>
        {t("squads.member.noSkins")}
      </p>
    );
  }
  const inLibrary = new Set(localMods.map((mod) => mod.remoteId));
  return (
    <ul className='flex flex-col gap-1'>
      {heroes.map((hero) => (
        <li className='flex flex-col gap-0.5' key={hero.heroKey}>
          <div className='flex items-center gap-1.5 text-sm'>
            <HeroIcon hero={hero.heroKey} />
            <span className='shrink-0 font-medium'>{hero.heroKey}</span>
            <span className='min-w-0 truncate text-muted-foreground'>
              {hero.skins
                .map(
                  (mod) =>
                    modName(mod.remoteId) ?? t("squads.member.unknownSkin"),
                )
                .join(", ")}
            </span>
            {canChangeSkins && (
              <Button
                className={`ml-auto h-auto ${LINK_CLASS}`}
                onClick={(event) =>
                  showWardrobe(event.currentTarget, hero.heroKey)
                }
                size='no-padding'
                variant='link'>
                {t("squads.member.changeSkin")}
              </Button>
            )}
          </div>
          {hero.skins.map((mod) => (
            <MemberSkinDownload key={mod.remoteId} remoteId={mod.remoteId} />
          ))}
          {skinsNeedingFileChoice(hero.skins, needsFileChoice, inLibrary).map(
            (remoteId) => {
              const choice = needsFileChoice.get(remoteId);
              return (
                <p
                  className='flex items-center gap-2 pl-6 text-muted-foreground text-xs'
                  key={remoteId}>
                  <span className='min-w-0 truncate'>
                    {t("squads.member.needsFileChoice", { mod: choice?.name })}
                  </span>
                  {choice?.kind === "variant" ? (
                    <ChooseSharedVariantButton
                      modName={choice.name}
                      remoteId={remoteId}
                      tree={choice.tree}
                    />
                  ) : (
                    <Link className={LINK_CLASS} to={`/mods/${remoteId}`}>
                      {t("squads.reception.openMod")}
                    </Link>
                  )}
                </p>
              );
            },
          )}
        </li>
      ))}
    </ul>
  );
};
