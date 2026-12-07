import { LightningIcon, WarningIcon } from "@phosphor-icons/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { STALE_TIME_POLL } from "@/lib/query-constants";
import { removeNextMatchSkins, useHotSwapStatus } from "@/lib/squads/hot-swap";
import { HOT_SWAP_TOGGLE_ID } from "@/lib/squads/hot-swap-toggle";
import { removeSquadsHud } from "@/lib/squads/squads-hud-library";
import { usePersistedStore } from "@/lib/store";
import { isGameRunning } from "@/lib/tauri-commands";
import { cn } from "@/lib/utils";
import { AdvancedGroup } from "./advanced-group";
import { AdvancedHotSwapStatus } from "./advanced-hot-swap-status";
import { AdvancedSwitchRow } from "./advanced-switch-row";
import { SquadConfirmDialog } from "./squad-confirm-dialog";

export const AdvancedHotSwap = () => {
  const { t } = useTranslation();
  const enabled = usePersistedStore((state) => state.hotSwapEnabled);
  const setEnabled = usePersistedStore((state) => state.setHotSwapEnabled);
  const guard = usePersistedStore((state) => state.hotSwapMatchmakingGuard);
  const setGuard = usePersistedStore(
    (state) => state.setHotSwapMatchmakingGuard,
  );
  const iconHud = usePersistedStore((state) => state.squadsIconHud);
  const setIconHud = usePersistedStore((state) => state.setSquadsIconHud);
  const gamePath = usePersistedStore((state) => state.gamePath);
  const status = useHotSwapStatus((state) => state.status);
  const [confirming, setConfirming] = useState(false);
  const { data: gameRunning = false } = useQuery({
    queryKey: ["is-game-running"],
    queryFn: isGameRunning,
    staleTime: STALE_TIME_POLL,
    enabled: !!gamePath,
  });
  const remove = useMutation({
    mutationFn: async () => {
      await removeNextMatchSkins();
      await removeSquadsHud();
    },
  });

  return (
    <AdvancedGroup
      id='squads-settings-experimental'
      title={t("squads.settings.groups.experimental")}>
      <div
        className={
          enabled
            ? "mt-2 rounded-xl border border-[rgb(var(--squad-warning)/0.2)] px-[17px] pt-[3px] pb-[15px]"
            : undefined
        }>
        <AdvancedSwitchRow
          badge={
            <span
              className={cn(
                "rounded-full bg-[rgb(var(--squad-warning)/0.122)] px-[7px] py-0.5 font-extrabold text-[rgb(var(--squad-warning))] text-[9px] uppercase leading-[1.2]",
                enabled && "tracking-[0.6px]",
              )}>
              {t("squads.settings.hotSwap.pill")}
            </span>
          }
          checked={enabled}
          description={t(
            enabled
              ? "squads.settings.hotSwap.descriptionOn"
              : "squads.settings.hotSwap.descriptionOff",
          )}
          id={HOT_SWAP_TOGGLE_ID}
          onCheckedChange={(checked) => {
            if (checked) {
              setConfirming(true);
              return;
            }
            setEnabled(false);
            remove.mutate();
          }}
          title={t("squads.settings.hotSwap.title")}
          variant={enabled ? "feature" : "default"}>
          <AdvancedHotSwapStatus
            enabled={enabled}
            gameRunning={gameRunning}
            status={status}
          />
        </AdvancedSwitchRow>
        {enabled && (
          <>
            <AdvancedSwitchRow
              checked={guard}
              description={t("squads.settings.hotSwap.guard.description")}
              id='toggle-squads-hot-swap-matchmaking-guard'
              indented
              onCheckedChange={setGuard}
              title={t("squads.settings.hotSwap.guard.title")}
              variant='featureSub'
            />
            <AdvancedSwitchRow
              checked={iconHud}
              description={t("squads.settings.hotSwap.iconHud.description")}
              divider={false}
              id='toggle-squads-icon-hud'
              indented
              onCheckedChange={setIconHud}
              title={t("squads.settings.hotSwap.iconHud.title")}
              variant='featureSub'
            />
            {iconHud && (
              <div className='flex items-center gap-2.5 rounded-[10px] border border-[rgb(var(--squad-warning)/0.251)] bg-[rgb(var(--squad-warning)/0.071)] px-[11px] py-[9px]'>
                <WarningIcon className='h-4 w-4 shrink-0 text-[rgb(var(--squad-warning))]' />
                <p className='text-[#F3E3BF] text-xs leading-[1.45]'>
                  {t("squads.settings.hotSwap.iconHud.ranked")}
                </p>
              </div>
            )}
          </>
        )}
      </div>
      <SquadConfirmDialog
        actionLabel={t("squads.advanced.hotSwapConfirmAction")}
        description={t("squads.advanced.hotSwapConfirmDescription")}
        icon={<LightningIcon />}
        onConfirm={() => setEnabled(true)}
        onOpenChange={setConfirming}
        open={confirming}
        title={t("squads.advanced.hotSwapConfirmTitle")}
      />
    </AdvancedGroup>
  );
};
