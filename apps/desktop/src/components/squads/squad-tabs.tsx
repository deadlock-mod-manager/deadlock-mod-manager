import type { Squad } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { Tabs, TabsContent, TabsList } from "@deadlock-mods/ui/components/tabs";
import { PlusIcon, SignInIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SquadCard } from "./squad-card";
import { SquadTabsTrigger } from "./squad-tabs-trigger";

const STRIP_BUTTON_CLASS = "h-7 rounded-[8px] px-2.5 font-semibold text-[13px]";

type SquadTabsProps = {
  serverOrigin: string;
  squads: readonly Squad[];
  steamId: string;
  /** Hidden when absent, as on a server where friends replace squads. */
  onJoinSquad?: () => void;
  onCreateSquad?: () => void;
  /** The right-hand column content above the squad picks of the selected squad. */
  renderAside?: (squad: Squad) => ReactNode;
  /** An id missing from `squads` selects the first squad. */
  selectedId: string | null;
  onSelectedChange: (squadId: string) => void;
};

export const SquadTabs = ({
  serverOrigin,
  squads,
  steamId,
  onJoinSquad,
  onCreateSquad,
  renderAside,
  selectedId: chosenId,
  onSelectedChange,
}: SquadTabsProps) => {
  const { t } = useTranslation();
  const selectedId = squads.some((squad) => squad.id === chosenId)
    ? chosenId
    : (squads[0]?.id ?? null);

  if (selectedId === null) return null;

  return (
    <Tabs
      className='flex flex-col gap-5'
      onValueChange={onSelectedChange}
      value={selectedId}>
      <div className='flex flex-wrap items-center gap-1.5 border-b'>
        <TabsList className='h-auto flex-wrap justify-start gap-1.5 rounded-none bg-transparent p-0'>
          {squads.map((squad) => (
            <SquadTabsTrigger key={squad.id} squad={squad} steamId={steamId} />
          ))}
        </TabsList>
        <div className='ml-auto flex items-center gap-1.5'>
          {onJoinSquad && (
            <Button
              className={STRIP_BUTTON_CLASS}
              icon={<SignInIcon className='size-4' />}
              onClick={onJoinSquad}
              variant='ghost'>
              {t("squads.redesign.e.tabs.joinWithCode")}
            </Button>
          )}
          {onCreateSquad && (
            <Button
              className={STRIP_BUTTON_CLASS}
              icon={<PlusIcon className='size-4' />}
              onClick={onCreateSquad}
              variant='ghost'>
              {t("squads.redesign.e.tabs.newSquad")}
            </Button>
          )}
        </div>
      </div>
      {squads.map((squad) => (
        <TabsContent className='mt-0' key={squad.id} value={squad.id}>
          <SquadCard
            aside={renderAside?.(squad)}
            serverOrigin={serverOrigin}
            squad={squad}
            steamId={steamId}
          />
        </TabsContent>
      ))}
    </Tabs>
  );
};
