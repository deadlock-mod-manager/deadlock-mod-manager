import { Button } from "@deadlock-mods/ui/components/button";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingToggleRow } from "@/components/settings/setting-row";
import { STALE_TIME_POLL } from "@/lib/query-constants";
import {
  type HotSwapStatus,
  removeNextMatchSkins,
  useHotSwapStatus,
} from "@/lib/squads/hot-swap";
import { HOT_SWAP_TOGGLE_ID } from "@/lib/squads/hot-swap-toggle";
import { removeSquadsHud } from "@/lib/squads/squads-hud-library";
import { requestReception } from "@/lib/squads/reception";
import { usePersistedStore } from "@/lib/store";
import { isGameRunning } from "@/lib/tauri-commands";
import { ConfirmSquadActionDialog } from "./confirm-squad-action-dialog";

const statusKey = (
  enabled: boolean,
  gameRunning: boolean,
  status: HotSwapStatus | null,
): string | null => {
  if (!enabled) {
    return status?.kind === "removing"
      ? "squads.advanced.hotSwapStatus.removing"
      : null;
  }
  if (!gameRunning) return "squads.advanced.hotSwapStatus.gameClosed";
  if (status === null) return "squads.advanced.hotSwapStatus.waiting";
  if (status.kind === "refused") {
    return `squadStatus.events.hotSwapRefused.${status.reason}`;
  }
  if (status.kind === "applied" && status.hideoutPending) {
    return "squads.advanced.hotSwapStatus.appliedHideoutLater";
  }
  return `squads.advanced.hotSwapStatus.${status.kind}`;
};

export const AdvancedHotSwap = () => {
  const { t, i18n } = useTranslation();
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
  const applyNow = useMutation({
    mutationFn: () => requestReception("change"),
  });

  const key = statusKey(enabled, gameRunning, status);
  const applied = status?.kind === "applied" ? status : null;

  return (
    <>
      <SettingToggleRow
        checked={enabled}
        description={t("squads.advanced.hotSwapDescription")}
        id={HOT_SWAP_TOGGLE_ID}
        notes={
          key && (
            <div className='flex flex-wrap items-center gap-3'>
              <p className='text-muted-foreground text-xs' role='status'>
                {t(key, {
                  heroes: applied?.heroes.join(", "),
                  time: applied
                    ? new Date(applied.at).toLocaleTimeString(i18n.language, {
                        timeStyle: "short",
                      })
                    : undefined,
                })}
              </p>
              {enabled && (
                <Button
                  disabled={!gameRunning || applyNow.isPending}
                  onClick={() => applyNow.mutate()}
                  size='sm'
                  variant='outline'>
                  {t("squads.advanced.hotSwapApplyNow")}
                </Button>
              )}
            </div>
          )
        }
        onCheckedChange={(checked) => {
          if (checked) {
            setConfirming(true);
            return;
          }
          setEnabled(false);
          remove.mutate();
        }}
        title={t("squads.advanced.hotSwap")}
      />
      {enabled && (
        <>
          <SettingToggleRow
            checked={guard}
            description={t(
              "squads.advanced.hotSwapMatchmakingGuardDescription",
            )}
            id='toggle-squads-hot-swap-matchmaking-guard'
            onCheckedChange={setGuard}
            title={t("squads.advanced.hotSwapMatchmakingGuard")}
          />
          <SettingToggleRow
            checked={iconHud}
            description={t("squads.advanced.iconHud.description")}
            id='toggle-squads-icon-hud'
            notes={
              <p className='text-muted-foreground text-xs'>
                {t("squads.advanced.iconHudNote")}
              </p>
            }
            onCheckedChange={setIconHud}
            title={t("squads.advanced.iconHud.title")}
          />
        </>
      )}
      <ConfirmSquadActionDialog
        actionLabel={t("squads.advanced.hotSwapConfirmAction")}
        description={t("squads.advanced.hotSwapConfirmDescription")}
        onConfirm={() => setEnabled(true)}
        onOpenChange={setConfirming}
        open={confirming}
        title={t("squads.advanced.hotSwapConfirmTitle")}
      />
    </>
  );
};
