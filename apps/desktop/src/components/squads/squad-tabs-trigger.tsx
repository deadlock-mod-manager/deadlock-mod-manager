import type { Squad } from "@deadlock-mods/shared";
import { TabsTrigger } from "@deadlock-mods/ui/components/tabs";
import { EyeSlashIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useSquadsSession } from "./squads-session-context";

export const SquadTabsTrigger = ({ squad }: { squad: Squad }) => {
  const { t } = useTranslation();
  const { steamId } = useSquadsSession();
  const notSharing =
    squad.members.find((member) => member.steamId === steamId)?.sharesSkins ===
    false;

  return (
    <TabsTrigger
      className='group -mb-px h-10 gap-2 rounded-none border-transparent border-b-2 bg-transparent px-3.5 font-medium text-muted-foreground shadow-none data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:font-bold data-[state=active]:text-foreground data-[state=active]:shadow-none'
      value={squad.id}>
      <span className='max-w-48 truncate'>{squad.name}</span>
      <span
        aria-label={t("squads.squad.members", { count: squad.members.length })}
        className='rounded-full bg-white/[0.06] px-2 py-[3px] font-semibold text-[11px] text-muted-foreground leading-none'>
        {squad.members.length}
      </span>
      {notSharing && (
        <span className='flex items-center gap-1 rounded-full border border-white/20 px-[7px] py-0.5 font-semibold text-[#CFC8BC] text-[11px] leading-none'>
          <EyeSlashIcon className='size-[11px]' />
          {t("squads.ownServer.tabs.notSharing")}
        </span>
      )}
    </TabsTrigger>
  );
};
