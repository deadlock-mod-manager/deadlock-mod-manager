import type { Squad, SquadPick } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  CheckIcon,
  DownloadSimpleIcon,
  ProhibitIcon,
} from "@phosphor-icons/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import ModButton from "@/components/mod-browsing/mod-button";
import { useMod } from "@/hooks/use-mod";
import { useGameRunning } from "@/hooks/use-mod-health";
import { gameBananaPageUrl } from "@/lib/mods/submission-ref";
import { memberLabel } from "@/lib/squads/member-label";
import { useRemoveSquadPick } from "@/lib/squads/use-squads";
import { usePersistedStore } from "@/lib/store";
import { findLocalMod } from "@/lib/store/selectors";
import { selectAllowNsfwFromSquads } from "@/lib/store/slices/sync-server";
import { SquadPickMenu } from "./squad-pick-menu";
import { SquadPickModLabel } from "./squad-pick-mod-label";
import { SquadPickNoteEditor } from "./squad-pick-note-editor";
import { SquadPickThumb } from "./squad-pick-thumb";
import { SquadPickUsers } from "./squad-pick-users";

type SquadPickRowProps = {
  serverOrigin: string;
  squad: Squad;
  pick: SquadPick;
  steamId: string;
};

export const SquadPickRow = ({
  serverOrigin,
  squad,
  pick,
  steamId,
}: SquadPickRowProps) => {
  const { t } = useTranslation();
  const { mod, isError } = useMod(pick.remoteId);
  const allowNsfw = usePersistedStore(selectAllowNsfwFromSquads);
  const inLibrary = usePersistedStore(
    (state) => findLocalMod(state.localMods, pick.remoteId) !== undefined,
  );
  const dismiss = usePersistedStore((state) => state.dismissSquadPick);
  const gameRunning = useGameRunning();
  const remove = useRemoveSquadPick(serverOrigin, squad.id);
  const [editingNote, setEditingNote] = useState(false);

  if (mod && mod.isNSFW !== false && !allowNsfw) return null;

  const adder =
    pick.addedBy === steamId
      ? null
      : memberLabel(
          squad.members.find((member) => member.steamId === pick.addedBy) ?? {
            steamId: pick.addedBy,
            displayName: null,
          },
        );
  const installable = !isError && mod?.downloadable === true;
  const unavailable = mod !== undefined && !installable;
  const pageUrl = !mod && isError ? gameBananaPageUrl(pick.remoteId) : null;
  const canManage = pick.addedBy === steamId || squad.ownerSteamId === steamId;
  const canEditNote = canManage && pick.usedBy !== undefined;

  return (
    <li className='flex flex-col gap-2 px-3.5 py-3'>
      <div className='flex items-center gap-3'>
        {mod && (
          <SquadPickThumb className='h-10 w-16 rounded-[6px]' mod={mod} />
        )}
        <div className='flex min-w-0 flex-1 flex-col gap-px'>
          {mod ? (
            <p className='truncate font-bold text-[13px] leading-[1.33]'>
              {mod.name}
            </p>
          ) : (
            <p className='font-mono text-[13px]'>{pick.remoteId}</p>
          )}
          <p className='text-[11px] text-muted-foreground leading-[1.33]'>
            {adder === null
              ? t("squads.redesign.e.picks.addedByYou")
              : t("squads.picks.addedBy", { name: adder })}
          </p>
          {mod && <SquadPickModLabel mod={mod} />}
        </div>
        <div className='flex shrink-0 flex-col items-end gap-1'>
          {inLibrary && (
            <span className='flex items-center gap-[5px] rounded-full bg-[#7DD3A0]/[0.078] px-2 py-[3px] font-semibold text-[#7DD3A0] text-[11px] leading-[1.33]'>
              <CheckIcon className='size-[11px]' />
              {t("squads.redesign.e.picks.inLibrary")}
            </span>
          )}
          {!inLibrary && unavailable && (
            <span className='flex items-center gap-[5px] rounded-full bg-[#F87171]/[0.07] px-2 py-[3px] font-semibold text-[#F87171] text-[11px] leading-[1.33]'>
              <ProhibitIcon className='size-[11px]' />
              {t("squads.picks.unavailable")}
            </span>
          )}
          {!inLibrary && installable && gameRunning && (
            <>
              <Button
                className='h-[33px] rounded-[8px] px-[13px] font-semibold text-xs leading-[1.33] shadow-none disabled:opacity-40'
                disabled
                icon={<DownloadSimpleIcon className='size-4' />}
                size='sm'
                variant='outline'>
                {t("squads.redesign.e.picks.install")}
              </Button>
              <span className='text-[#CFC8BC] text-xs leading-[1.33]'>
                {t("squads.picks.closeGame")}
              </span>
            </>
          )}
          {!inLibrary && mod && installable && !gameRunning && (
            <ModButton
              analyticsEntryPoint='other'
              refuseIfGameRunning
              remoteMod={mod}
              variant='default'
            />
          )}
          {pageUrl && (
            <Button
              className='px-0'
              onClick={() => void openUrl(pageUrl)}
              size='sm'
              variant='link'>
              {t("squads.picks.openOnGameBanana")}
            </Button>
          )}
        </div>
      </div>
      {editingNote ? (
        <SquadPickNoteEditor
          onClose={() => setEditingNote(false)}
          pick={pick}
          serverOrigin={serverOrigin}
          squadId={squad.id}
        />
      ) : (
        pick.note && (
          <p className='break-words text-[#CFC8BC] text-xs leading-[1.45]'>
            {t("squads.redesign.e.picks.note", { note: pick.note })}
          </p>
        )
      )}
      <div className='flex flex-wrap items-center gap-1.5'>
        {pick.usedBy !== undefined && (
          <SquadPickUsers
            members={squad.members}
            steamId={steamId}
            usedBy={pick.usedBy}
          />
        )}
        <div className='ml-auto flex items-center gap-1.5'>
          <Button
            className='rounded-[8px] px-3.5'
            onClick={() => dismiss(squad.id, pick.remoteId)}
            size='sm'
            variant='outline'>
            {t("squads.redesign.e.picks.hide")}
          </Button>
          {canManage && (
            <SquadPickMenu
              modName={mod?.name ?? pick.remoteId}
              onEditNote={
                canEditNote && !editingNote
                  ? () => setEditingNote(true)
                  : undefined
              }
              onRemove={() => remove.mutate(pick.remoteId)}
              removing={remove.isPending}
            />
          )}
        </div>
      </div>
      {unavailable && (
        <p className='text-muted-foreground text-xs leading-[1.33]'>
          {adder === null
            ? t("squads.redesign.e.picks.unavailableHintOwn")
            : t("squads.redesign.e.picks.unavailableHint", { name: adder })}
        </p>
      )}
    </li>
  );
};
