import { Button } from "@deadlock-mods/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@deadlock-mods/ui/components/dropdown-menu";
import {
  MoreHorizontal,
  Pause,
  Play,
  Shuffle,
  Trash2,
  Undo2,
} from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import { useConfirm } from "@/components/providers/alert-dialog";
import { useOwnSkinsWaiting } from "@/components/skins/use-own-skins-waiting";
import type { ShuffleSelection } from "@/lib/mods/hero-shuffle.types";
import type { OwnSkinsProgress } from "@/lib/mods/own-skins.types";

interface ShuffleSummaryProps {
  /** Heroes in Shuffle. */
  count: number;
  /** Those with enough ticks to roll. */
  rolling: number;
  busy: boolean;
  /** Heroes the last "Shuffle all heroes" added, while it can be undone. */
  added: number | null;
  canAddAll: boolean;
  progress: OwnSkinsProgress | null;
  selection: ShuffleSelection;
  onAddAll: () => void;
  onUndo: () => void;
  onChange: (selection: ShuffleSelection) => void;
}

/** What Shuffle does at the moment, with everything that applies to all heroes. */
export const ShuffleSummary = ({
  count,
  rolling,
  busy: changing,
  added,
  canAddAll,
  progress,
  selection,
  onAddAll,
  onUndo,
  onChange,
}: ShuffleSummaryProps) => {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const ownSkinsWait = useOwnSkinsWaiting();
  const busy = changing || progress !== null;
  const paused = count > 0 && !selection.skinRandomizerEnabled;

  const title =
    count === 0
      ? t("skins.shuffle.introTitle")
      : paused
        ? t("skins.shuffle.pausedTitle")
        : t("skins.shuffle.activeTitle", { count: rolling });
  const detail =
    progress && progress.total > 1
      ? t("skins.shuffle.restoring", {
          done: progress.done,
          total: progress.total,
        })
      : ownSkinsWait
        ? t("skins.shuffle.restoreLater")
        : added !== null
          ? t("skins.shuffle.added", { count: added })
          : paused
            ? t("skins.shuffle.pausedDetail", { count })
            : t(
                count === 0
                  ? "skins.shuffle.introDetail"
                  : "skins.shuffle.activeDetail",
              );

  const clearAll = async () => {
    const confirmed = await confirm({
      title: t("skins.shuffle.clearTitle"),
      body: t("skins.shuffle.clearDescription"),
      tone: "destructive",
      actionButton: t("skins.shuffle.clearAction"),
      cancelButton: t("common.cancel"),
    });
    if (confirmed)
      onChange({
        ...selection,
        shuffleHeroes: {},
        randomizerSkins: {},
        randomizerDefaultHeroes: {},
      });
  };

  return (
    <div className='flex flex-wrap items-center justify-between gap-x-4 gap-y-2'>
      <div className='min-w-0'>
        <h2 className='font-semibold text-base leading-6'>{title}</h2>
        <p className='text-muted-foreground text-sm' role='status'>
          {detail}
        </p>
      </div>
      <div className='flex shrink-0 items-center gap-2'>
        {added !== null ? (
          <Button
            disabled={busy}
            icon={<Undo2 />}
            onClick={onUndo}
            size='sm'
            variant='outline'>
            {t("skins.shuffle.undo")}
          </Button>
        ) : (
          !paused &&
          canAddAll && (
            <Button
              disabled={busy}
              icon={<Shuffle />}
              onClick={onAddAll}
              size='sm'
              variant={count === 0 ? "default" : "outline"}>
              {t("skins.shuffle.addAll")}
            </Button>
          )
        )}
        {count > 0 && (
          <>
            <Button
              disabled={busy}
              icon={paused ? <Play /> : <Pause />}
              onClick={() =>
                onChange({ ...selection, skinRandomizerEnabled: paused })
              }
              size='sm'
              variant={paused ? "default" : "ghost"}>
              {t(paused ? "skins.shuffle.resume" : "skins.shuffle.pause")}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  aria-label={t("skins.shuffle.more")}
                  className='size-8 text-muted-foreground'
                  disabled={busy}
                  size='icon'
                  variant='ghost'>
                  <MoreHorizontal className='size-4' />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align='end'>
                <DropdownMenuItem
                  className='text-destructive focus:bg-destructive/10 focus:text-destructive'
                  onSelect={() => void clearAll()}>
                  <Trash2 className='size-4' />
                  {t("skins.shuffle.clearAll")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
      </div>
    </div>
  );
};
