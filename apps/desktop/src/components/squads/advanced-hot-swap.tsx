import { WarningIcon } from "@phosphor-icons/react";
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
import { ConfirmSquadActionDialog } from "./confirm-squad-action-dialog";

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
      title={t("squads.redesign.c.groups.experimental")}>
      <div
        className={
          enabled
            ? "mt-2 rounded-xl border border-[#E3B35A33] px-[17px] pt-[3px] pb-[15px]"
            : undefined
        }>
        <AdvancedSwitchRow
          badge={
            <span
              className={cn(
                "rounded-full bg-[#E3B35A1F] px-[7px] py-0.5 font-extrabold text-[#E3B35A] text-[9px] uppercase leading-[1.2]",
                enabled && "tracking-[0.6px]",
              )}>
              {t("squads.redesign.c.hotSwap.pill")}
            </span>
          }
          checked={enabled}
          description={t(
            enabled
              ? "squads.redesign.c.hotSwap.descriptionOn"
              : "squads.redesign.c.hotSwap.descriptionOff",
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
          title={t("squads.redesign.c.hotSwap.title")}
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
              description={t("squads.redesign.c.hotSwap.guard.description")}
              id='toggle-squads-hot-swap-matchmaking-guard'
              indented
              onCheckedChange={setGuard}
              title={t("squads.redesign.c.hotSwap.guard.title")}
              variant='featureSub'
            />
            <AdvancedSwitchRow
              checked={iconHud}
              description={t("squads.redesign.c.hotSwap.iconHud.description")}
              divider={false}
              id='toggle-squads-icon-hud'
              indented
              onCheckedChange={setIconHud}
              title={t("squads.redesign.c.hotSwap.iconHud.title")}
              variant='featureSub'
            />
            {iconHud && (
              <div className='flex items-center gap-2.5 rounded-[10px] border border-[#E3B35A40] bg-[#E3B35A12] px-[11px] py-[9px]'>
                <WarningIcon className='h-4 w-4 shrink-0 text-[#E3B35A]' />
                <p className='text-[#F3E3BF] text-xs leading-[1.45]'>
                  {t("squads.redesign.c.hotSwap.iconHud.ranked")}
                </p>
              </div>
            )}
          </>
        )}
      </div>
      <ConfirmSquadActionDialog
        actionLabel={t("squads.advanced.hotSwapConfirmAction")}
        description={t("squads.advanced.hotSwapConfirmDescription")}
        onConfirm={() => setEnabled(true)}
        onOpenChange={setConfirming}
        open={confirming}
        title={t("squads.advanced.hotSwapConfirmTitle")}
      />
    </AdvancedGroup>
  );
};
