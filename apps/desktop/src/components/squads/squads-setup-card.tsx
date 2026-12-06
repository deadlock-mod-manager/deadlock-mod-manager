import type { Squad } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { Switch } from "@deadlock-mods/ui/components/switch";
import { CheckIcon, PencilSimpleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  addSuggestedHeroes,
  EMPTY_ROSTER,
  heroesByTier,
  type MainRoster,
} from "@/lib/squads/main-priorities";
import { useSetSquadSharing } from "@/lib/squads/use-squads";
import { useSuggestedMainHeroes } from "@/lib/squads/use-suggested-main-heroes";
import { usePersistedStore } from "@/lib/store";
import type { ReceptionMode } from "@/lib/store/slices/sync-server";
import { EditMainHeroesDialog } from "./edit-main-heroes-dialog";
import { SquadsSetupCardMains } from "./squads-setup-card-mains";
import { SquadsSetupCardPreview } from "./squads-setup-card-preview";
import { SquadsSetupCardReception } from "./squads-setup-card-reception";
import { SquadsSetupCardRow } from "./squads-setup-card-row";

type SquadsSetupCardProps = {
  serverOrigin: string;
  squads: readonly Squad[];
  steamId: string;
  onDone?: () => void;
};

const SHARE_ID = "squads-setup-share";
const IN_GAME_ID = "squads-setup-in-game";
const RECEPTION_ID = "squads-setup-reception";
const MAINS_ID = "squads-setup-mains";

/** Asked once after sign-in: nothing is shared or put on by itself before it is saved. */
export const SquadsSetupCard = ({
  serverOrigin,
  squads,
  steamId,
  onDone,
}: SquadsSetupCardProps) => {
  const { t } = useTranslation();
  const setShareSkins = usePersistedStore((state) => state.setShareSkins);
  const setShowWhenInGame = usePersistedStore(
    (state) => state.setShowWhenInGame,
  );
  const setReceptionDefault = usePersistedStore(
    (state) => state.setReceptionDefault,
  );
  const mainHeroes = usePersistedStore((state) => state.mainHeroes);
  const mainPriorities = usePersistedStore((state) => state.mainPriorities);
  const setMainHeroes = usePersistedStore((state) => state.setMainHeroes);
  const setSharing = useSetSquadSharing(serverOrigin);
  const offerSuggestions = mainHeroes.length === 0;
  const suggestion = useSuggestedMainHeroes(steamId, offerSuggestions);
  const [share, setShare] = useState(false);
  const [showInGame, setShowInGame] = useState(false);
  const [reception, setReception] = useState<ReceptionMode>("ask");
  const [editOpen, setEditOpen] = useState(false);
  const roster: MainRoster = offerSuggestions
    ? addSuggestedHeroes(EMPTY_ROSTER, suggestion.heroes)
    : { heroes: mainHeroes, priorities: mainPriorities };
  const heroes = heroesByTier(roster.heroes, roster.priorities);

  const keepSuggestedMains = () => {
    if (offerSuggestions && roster.heroes.length > 0) {
      setMainHeroes(roster.heroes, roster.priorities);
    }
  };

  const save = () => {
    setShareSkins(share);
    setShowWhenInGame(showInGame);
    setReceptionDefault(reception);
    keepSuggestedMains();
    for (const squad of squads) {
      const me = squad.members.find((member) => member.steamId === steamId);
      if (me && me.sharesSkins !== share) {
        setSharing.mutate({ squadId: squad.id, sharesSkins: share });
      }
    }
    onDone?.();
  };

  return (
    <div className='flex items-start gap-6'>
      <section
        aria-labelledby='squads-setup-card-title'
        className='flex min-w-0 max-w-[820px] flex-1 flex-col rounded-[14px] border border-primary/20 bg-foreground/[0.03] px-[27px] py-[23px]'>
        <h2
          className='pb-1.5 font-bold text-[18px] leading-[22px]'
          id='squads-setup-card-title'>
          {t("squads.redesign.a.setup.title")}
        </h2>
        <SquadsSetupCardRow
          control={
            <Switch
              aria-describedby={`${SHARE_ID}-description`}
              aria-labelledby={`${SHARE_ID}-title`}
              className='data-[state=unchecked]:bg-muted data-[state=unchecked]:[&>span]:bg-muted-foreground'
              checked={share}
              onCheckedChange={setShare}
            />
          }
          description={t("squads.redesign.a.setup.share.description")}
          id={SHARE_ID}
          title={t("squads.redesign.a.setup.share.title")}
        />
        <SquadsSetupCardRow
          control={
            <Switch
              aria-describedby={`${IN_GAME_ID}-description`}
              aria-labelledby={`${IN_GAME_ID}-title`}
              className='data-[state=unchecked]:bg-muted data-[state=unchecked]:[&>span]:bg-muted-foreground'
              checked={showInGame}
              onCheckedChange={setShowInGame}
            />
          }
          description={t("squads.redesign.a.setup.inGame.description")}
          id={IN_GAME_ID}
          title={t("squads.redesign.a.setup.inGame.title")}
        />
        <SquadsSetupCardRow
          control={
            <SquadsSetupCardReception
              describedBy={`${RECEPTION_ID}-description`}
              labelledBy={`${RECEPTION_ID}-title`}
              onChange={setReception}
              value={reception}
            />
          }
          description={t("squads.redesign.a.setup.reception.description")}
          id={RECEPTION_ID}
          title={t("squads.redesign.a.setup.reception.title")}
        />
        <SquadsSetupCardRow
          control={
            <Button
              aria-describedby={`${MAINS_ID}-description`}
              icon={<PencilSimpleIcon />}
              className='h-[33px] px-[13px] leading-[17px]'
              onClick={() => {
                keepSuggestedMains();
                setEditOpen(true);
              }}
              variant='outline'>
              {t("squads.redesign.a.setup.mains.edit")}
            </Button>
          }
          description={t(
            offerSuggestions && heroes.length > 0
              ? "squads.redesign.a.setup.mains.suggested"
              : "squads.redesign.a.setup.mains.description",
          )}
          divided={false}
          id={MAINS_ID}
          title={t("squads.redesign.a.setup.mains.title")}
        />
        <SquadsSetupCardMains
          emptyLabel={t(
            suggestion.isFetching
              ? "squads.redesign.a.setup.mains.loading"
              : "squads.redesign.a.setup.mains.none",
          )}
          heroes={heroes}
        />
        <div className='flex flex-wrap items-center justify-between gap-3 pt-5'>
          <p className='text-foreground/80 text-xs leading-[15px]'>
            {t(
              share
                ? "squads.redesign.a.setup.footer.sharing"
                : "squads.redesign.a.setup.footer.notSharing",
            )}
          </p>
          <Button
            className='h-[33px] px-3.5 font-semibold leading-[17px]'
            icon={<CheckIcon />}
            onClick={save}>
            {t("squads.redesign.a.setup.save")}
          </Button>
        </div>
      </section>
      <SquadsSetupCardPreview heroes={heroes} sharing={share} />
      <EditMainHeroesDialog
        onOpenChange={setEditOpen}
        open={editOpen}
        steamId={steamId}
      />
    </div>
  );
};
