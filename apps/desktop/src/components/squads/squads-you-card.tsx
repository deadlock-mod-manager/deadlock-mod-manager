import type { Squad } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { SwordIcon, TShirtIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { loadoutSkins } from "@/lib/squads/loadout-skins";
import { memberLabel } from "@/lib/squads/member-label";
import { memberMains } from "@/lib/squads/member-mains";
import { useModNames } from "@/lib/squads/use-mod-names";
import { usePersistedStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { useWardrobeDialog } from "@/lib/wardrobe-dialog";
import { EditMainHeroesDialog } from "./edit-main-heroes-dialog";
import { MemberRowSelfAvatar } from "./member-row-self-avatar";
import { SQUAD_BUTTON } from "./prompt-button-classes";
import { SquadsReadyCardSummary } from "./squads-ready-card-summary";
import { SquadsYouCardMain } from "./squads-you-card-main";

const ACTION_BUTTON_CLASS = `${SQUAD_BUTTON} flex-1 font-semibold shadow-none`;

type SquadsYouCardProps = {
  /** The squad whose copy of the user's loadout the card reads. */
  squad: Squad;
  /** Every squad, for the readiness line of the compact card. */
  squads: readonly Squad[];
  steamId: string;
  /** The own-server variant: one squad's sharing, no mains list, a readiness line. */
  compact?: boolean;
};

export const SquadsYouCard = ({
  squad,
  squads,
  steamId,
  compact = false,
}: SquadsYouCardProps) => {
  const { t } = useTranslation();
  const showWardrobe = useWardrobeDialog((state) => state.show);
  const shareSkins = usePersistedStore((state) => state.shareSkins);
  const mainHeroes = usePersistedStore((state) => state.mainHeroes);
  const mainPriorities = usePersistedStore((state) => state.mainPriorities);
  const displayName = usePersistedStore((state) => state.syncDisplayName);
  const [mainsOpen, setMainsOpen] = useState(false);
  const self = squad.members.find((member) => member.steamId === steamId);
  const skins = loadoutSkins(self?.loadout?.loadout);
  const modName = useModNames(skins.map(({ mod }) => mod.remoteId));
  const skinName = (remoteId: string) =>
    modName(remoteId) ?? t("squads.member.unknownSkin");
  const sharingHere = shareSkins && self?.sharesSkins !== false;
  const shared = sharingHere ? skins : [];
  const name = displayName ?? (self ? memberLabel(self) : "");

  const status = !shareSkins
    ? t("squads.member.ownSharingOff")
    : !sharingHere
      ? t("squads.redesign.b.you.notSharingHere")
      : t(
          compact
            ? "squads.redesign.b.you.sharingHere"
            : "squads.redesign.b.you.sharing",
          { count: shared.length },
        );

  return (
    <section className='flex flex-col gap-3 rounded-xl border border-foreground/5 bg-card p-[15px]'>
      <header className='flex items-center gap-2.5'>
        <MemberRowSelfAvatar name={name} steamId={steamId} />
        <div
          className={cn(
            "flex min-w-0 flex-1 flex-col",
            compact ? "gap-px" : "gap-0.5",
          )}>
          {compact ? (
            <>
              <h2 className='font-bold text-[13px] leading-[1.2]'>{status}</h2>
              {shared.length > 0 && (
                <p className='text-muted-foreground text-xs leading-[1.45]'>
                  {shared.map(({ mod }) => skinName(mod.remoteId)).join(", ")}
                </p>
              )}
            </>
          ) : (
            <>
              <h2 className='truncate font-semibold text-sm leading-[18px]'>
                {name}
              </h2>
              <p className='text-muted-foreground text-xs'>{status}</p>
            </>
          )}
        </div>
      </header>
      {!compact &&
        (mainHeroes.length > 0 ? (
          <ul className='flex flex-col gap-3'>
            {memberMains(mainHeroes, mainPriorities).map(({ hero, tier }) => (
              <SquadsYouCardMain
                hero={hero}
                key={hero}
                skins={shared
                  .filter((skin) => skin.hero === hero)
                  .map(({ mod }) => skinName(mod.remoteId))}
                tier={tier}
              />
            ))}
          </ul>
        ) : (
          <p className='text-muted-foreground text-xs'>
            {t("friends.myHeroes.noMains")}
          </p>
        ))}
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
      </div>
      {compact ? (
        <SquadsReadyCardSummary squads={squads} steamId={steamId} />
      ) : (
        <p className='text-muted-foreground text-xs leading-[1.45]'>
          {t("squads.redesign.b.you.helper")}
        </p>
      )}
      <EditMainHeroesDialog
        onOpenChange={setMainsOpen}
        open={mainsOpen}
        steamId={steamId}
      />
    </section>
  );
};
