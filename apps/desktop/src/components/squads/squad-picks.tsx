import { MAX_SQUAD_PICKS, type Squad } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { LightbulbIcon, PlusIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";
import { squadPickKey } from "@/lib/store/slices/squads";
import { squadButtonVariants } from "./squad-button-variants";
import { SquadPickAddDialog } from "./squad-pick-add-dialog";
import { SquadPickRow } from "./squad-pick-row";
import { SquadsCard } from "./squads-card";

/** Mods members recommend for the squad; each member installs them or hides them. */
export const SquadPicks = ({ squad }: { squad: Squad }) => {
  const { t } = useTranslation();
  const dismissed = usePersistedStore((state) => state.dismissedSquadPicks);
  const [adding, setAdding] = useState(false);
  if (squad.picks === undefined) return null;

  const visible = squad.picks.filter(
    (pick) => !dismissed[squadPickKey(squad.id, pick.remoteId)],
  );

  return (
    <SquadsCard className='flex flex-col'>
      <div className='flex items-center gap-3 border-b px-4 py-3.5'>
        <div className='min-w-0 flex-1 space-y-0.5'>
          <h3 className='font-bold text-[15px] leading-5'>
            {t("squads.ownServer.picks.title", {
              picks: squad.picks.length,
              max: MAX_SQUAD_PICKS,
            })}
          </h3>
          <p className='text-muted-foreground text-xs leading-[14px]'>
            {t("squads.ownServer.picks.subtitle")}
          </p>
        </div>
        <Button
          className={squadButtonVariants({ size: "card", variant: "plain" })}
          icon={<PlusIcon className='size-4' />}
          onClick={() => setAdding(true)}
          variant='outline'>
          {t("squads.ownServer.picks.suggestMod")}
        </Button>
      </div>
      {visible.length === 0 ? (
        <p className='border-b px-4 py-3 text-muted-foreground text-sm'>
          {t("squads.picks.empty")}
        </p>
      ) : (
        <ul className='divide-y border-b'>
          {visible.map((pick) => (
            <SquadPickRow key={pick.remoteId} pick={pick} squad={squad} />
          ))}
        </ul>
      )}
      <p className='flex items-start gap-2 px-4 py-3 text-muted-foreground text-xs leading-[1.21]'>
        <LightbulbIcon className='size-3.5 shrink-0' />
        {t("squads.ownServer.picks.tip")}
      </p>
      <SquadPickAddDialog
        onOpenChange={setAdding}
        open={adding}
        squad={squad}
      />
    </SquadsCard>
  );
};
