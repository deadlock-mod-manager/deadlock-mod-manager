import {
  EyeSlashIcon,
  LockSimpleIcon,
  UsersThreeIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useShallow } from "zustand/react/shallow";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { buildLoadout } from "@/lib/squads/build-loadout";
import { loadoutSkins } from "@/lib/squads/loadout-skins";
import { useModNames } from "@/lib/squads/use-mod-names";
import { loadoutInput } from "@/lib/squads/use-publish-loadout";
import { usePersistedStore } from "@/lib/store";
import { cn } from "@/lib/utils";

type SquadsSetupCardPreviewProps = {
  heroes: readonly string[];
  sharing: boolean;
};

export const SquadsSetupCardPreview = ({
  heroes,
  sharing,
}: SquadsSetupCardPreviewProps) => {
  const { t } = useTranslation();
  const skinIds = usePersistedStore(
    useShallow((state) => {
      const { loadout } = buildLoadout({
        ...loadoutInput(state),
        mainHeroes: heroes,
      });
      const skins = loadoutSkins(loadout);
      return heroes.map(
        (hero) =>
          skins.find((skin) => skin.heroKey === hero)?.mod.remoteId ?? null,
      );
    }),
  );
  const modName = useModNames(skinIds.filter((remoteId) => remoteId !== null));
  const HintIcon = sharing ? UsersThreeIcon : LockSimpleIcon;

  return (
    <aside className='flex w-[300px] shrink-0 flex-col gap-3 self-start rounded-[14px] border border-white/[0.08] bg-background-dark p-[17px]'>
      <p className='font-bold text-[11px] text-muted-foreground leading-[13px] tracking-[1px]'>
        {t("squads.onboarding.setup.preview.label")}
      </p>
      {!sharing && (
        <span className='flex items-center gap-1.5 self-start rounded-full bg-white/[0.06] px-[9px] py-1 font-semibold text-[11px] text-foreground/80 leading-[13px]'>
          <EyeSlashIcon aria-hidden className='size-3' />
          {t("squads.onboarding.setup.preview.hidden")}
        </span>
      )}
      {heroes.length > 0 && (
        <ul className='flex flex-col gap-2'>
          {heroes.map((hero, index) => {
            const remoteId = skinIds[index];
            return (
              <li
                className={cn(
                  "flex items-center gap-3 rounded-[10px] border bg-foreground/[0.03] p-[7px]",
                  !sharing && "opacity-[0.55]",
                )}
                key={hero}>
                <HeroIcon
                  className={cn(
                    "h-[54px] w-10 rounded-[7px]",
                    !sharing && "opacity-[0.55]",
                  )}
                  hero={hero}
                  variant='card'
                />
                <div className='flex min-w-0 flex-col gap-0.5'>
                  <span className='font-bold text-[13px] leading-4'>
                    {hero}
                  </span>
                  <span className='truncate text-[11px] text-muted-foreground leading-[13px]'>
                    {remoteId === null
                      ? t("squads.onboarding.setup.preview.noSkin")
                      : (modName(remoteId) ?? t("squads.member.unknownSkin"))}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className='flex items-center gap-2 text-muted-foreground text-xs leading-[1.45]'>
        <HintIcon aria-hidden className='size-3.5 shrink-0' />
        {t(
          heroes.length === 0
            ? "squads.onboarding.setup.preview.noMains"
            : sharing
              ? "squads.onboarding.setup.preview.shared"
              : "squads.onboarding.setup.preview.hint",
        )}
      </p>
    </aside>
  );
};
