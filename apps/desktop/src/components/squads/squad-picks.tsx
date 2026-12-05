import { MAX_SQUAD_PICKS, type Squad } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@deadlock-mods/ui/components/collapsible";
import { ChevronDown } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";
import { squadPickKey } from "@/lib/store/slices/sync-server";
import { SquadPickAddForm } from "./squad-pick-add-form";
import { SquadPickRow } from "./squad-pick-row";

type SquadPicksProps = {
  serverOrigin: string;
  squad: Squad;
  steamId: string;
};

/** Mods members recommend; rows look their mod up only once the section is opened. */
export const SquadPicks = ({
  serverOrigin,
  squad,
  steamId,
}: SquadPicksProps) => {
  const { t } = useTranslation();
  const dismissed = usePersistedStore((state) => state.dismissedSquadPicks);
  if (squad.picks === undefined) return null;

  const visible = squad.picks.filter(
    (pick) => !dismissed[squadPickKey(squad.id, pick.remoteId)],
  );

  return (
    <Collapsible className='border-t pt-2'>
      <CollapsibleTrigger asChild>
        <Button className='group' size='sm' variant='ghost'>
          {t("squads.picks.title")}
          <ChevronDown className='size-4 transition-transform group-data-[state=open]:rotate-180' />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className='flex flex-col gap-3 pt-2'>
        {visible.length === 0 ? (
          <p className='text-muted-foreground text-sm'>
            {t("squads.picks.empty")}
          </p>
        ) : (
          <ul className='divide-y'>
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
        {squad.picks.length >= MAX_SQUAD_PICKS ? (
          <p className='text-muted-foreground text-xs'>
            {t("squads.picks.limitReached")}
          </p>
        ) : (
          <SquadPickAddForm serverOrigin={serverOrigin} squad={squad} />
        )}
      </CollapsibleContent>
    </Collapsible>
  );
};
