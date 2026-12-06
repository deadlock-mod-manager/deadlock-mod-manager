import { MAX_SQUAD_PICKS, type Squad } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { LightbulbIcon, PlusIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";
import { squadPickKey } from "@/lib/store/slices/sync-server";
import { SQUAD_BUTTON } from "./prompt-button-classes";
import { SquadPickAddDialog } from "./squad-pick-add-dialog";
import { SquadPickRow } from "./squad-pick-row";

type SquadPicksProps = {
  serverOrigin: string;
  squad: Squad;
  steamId: string;
};

/** Mods members recommend for the squad; each member installs them or hides them. */
export const SquadPicks = ({
  serverOrigin,
  squad,
  steamId,
}: SquadPicksProps) => {
  const { t } = useTranslation();
  const dismissed = usePersistedStore((state) => state.dismissedSquadPicks);
  const [adding, setAdding] = useState(false);
  if (squad.picks === undefined) return null;

  const visible = squad.picks.filter(
    (pick) => !dismissed[squadPickKey(squad.id, pick.remoteId)],
  );

  return (
    <section className='flex flex-col rounded-xl border border-white/[0.06] bg-card'>
      <div className='flex items-center gap-3 border-b px-4 py-3.5'>
        <div className='min-w-0 flex-1 space-y-0.5'>
          <h3 className='font-bold text-[15px] leading-5'>
            {t("squads.redesign.e.picks.title", {
              picks: squad.picks.length,
              max: MAX_SQUAD_PICKS,
            })}
          </h3>
          <p className='text-muted-foreground text-xs leading-[14px]'>
            {t("squads.redesign.e.picks.subtitle")}
          </p>
        </div>
        <Button
          className={SQUAD_BUTTON}
          icon={<PlusIcon className='size-4' />}
          onClick={() => setAdding(true)}
          variant='outline'>
          {t("squads.redesign.e.picks.suggestMod")}
        </Button>
      </div>
      {visible.length === 0 ? (
        <p className='border-b px-4 py-3 text-muted-foreground text-sm'>
          {t("squads.picks.empty")}
        </p>
      ) : (
        <ul className='divide-y border-b'>
          {visible.map((pick) => (
            <SquadPickRow
              key={pick.remoteId}
              pick={pick}
              serverOrigin={serverOrigin}
              squad={squad}
              steamId={steamId}
            />
          ))}
        </ul>
      )}
      <p className='flex items-start gap-2 px-4 py-3 text-muted-foreground text-xs leading-[1.21]'>
        <LightbulbIcon className='size-3.5 shrink-0' />
        {t("squads.redesign.e.picks.tip")}
      </p>
      <SquadPickAddDialog
        onOpenChange={setAdding}
        open={adding}
        serverOrigin={serverOrigin}
        squad={squad}
      />
    </section>
  );
};
