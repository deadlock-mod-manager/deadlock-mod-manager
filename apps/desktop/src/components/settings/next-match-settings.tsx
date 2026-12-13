import { WarningIcon } from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { NextMatchConfirmation } from "@/components/wardrobe/next-match-confirmation";
import { useGameRunning } from "@/hooks/use-mod-health";
import { isSquadsHud } from "@/lib/constants";
import { nextMatchSkinsOn } from "@/lib/next-match-skins";
import { removeNextMatchSkins, useHotSwapStatus } from "@/lib/squads/hot-swap";
import { HOT_SWAP_TOGGLE_ID } from "@/lib/squads/hot-swap-toggle";
import { cleanUpSquadsHud } from "@/lib/squads/squads-hud-library";
import { usePersistedStore } from "@/lib/store";
import { ModStatus } from "@/types/mods";
import { NextMatchStatus } from "./next-match-status";
import { SettingToggleRow } from "./setting-row";

export const NextMatchSettings = ({
  compact = false,
}: {
  compact?: boolean;
}) => {
  const { t } = useTranslation();
  const enabled = usePersistedStore(nextMatchSkinsOn);
  const setEnabled = usePersistedStore((state) => state.setHotSwapEnabled);
  const guard = usePersistedStore((state) => state.hotSwapMatchmakingGuard);
  const setGuard = usePersistedStore(
    (state) => state.setHotSwapMatchmakingGuard,
  );
  const iconHud = usePersistedStore((state) => state.squadsIconHud);
  const setIconHud = usePersistedStore((state) => state.setSquadsIconHud);
  const nativeCards = usePersistedStore((state) => state.squadsNativeCards);
  const setNativeCards = usePersistedStore(
    (state) => state.setSquadsNativeCards,
  );
  const status = useHotSwapStatus((state) => state.status);
  const [confirming, setConfirming] = useState(false);
  const gameRunning = useGameRunning();
  const hudMounted = usePersistedStore((state) =>
    state.localMods.some(
      (mod) =>
        isSquadsHud(mod) &&
        mod.status === ModStatus.Installed &&
        state.isModEnabledInCurrentProfile(mod.remoteId),
    ),
  );
  const remove = useMutation({
    mutationFn: async () => {
      await removeNextMatchSkins();
      await cleanUpSquadsHud();
    },
  });

  return (
    <div className='flex flex-col gap-3'>
      <SettingToggleRow
        checked={enabled}
        compact={compact}
        description={t(
          enabled
            ? "squads.settings.hotSwap.descriptionOn"
            : "squads.settings.hotSwap.descriptionOff",
        )}
        disabled={remove.isPending}
        extra={
          <span className='shrink-0 rounded-md bg-amber-500/10 px-2 py-1 font-semibold text-amber-600 text-xs dark:text-amber-400'>
            {t("squads.settings.hotSwap.pill")}
          </span>
        }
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
      />
      <NextMatchStatus
        enabled={enabled}
        gameRunning={gameRunning}
        status={status}
      />
      {enabled && (
        <div
          className={
            compact
              ? "flex flex-col gap-4 pt-1"
              : "flex flex-col gap-4 border-l-2 pl-4"
          }>
          <SettingToggleRow
            checked={guard}
            compact={compact}
            description={t("squads.settings.hotSwap.guard.description")}
            id='toggle-squads-hot-swap-matchmaking-guard'
            onCheckedChange={setGuard}
            title={t("squads.settings.hotSwap.guard.title")}
          />
          <SettingToggleRow
            checked={nativeCards}
            compact={compact}
            description={t("squads.settings.hotSwap.nativeCards.description")}
            id='toggle-squads-native-cards'
            onCheckedChange={setNativeCards}
            title={t("squads.settings.hotSwap.nativeCards.title")}
          />
          <SettingToggleRow
            checked={iconHud}
            compact={compact}
            description={t("squads.settings.hotSwap.iconHud.description")}
            id='toggle-squads-icon-hud'
            onCheckedChange={setIconHud}
            title={t("squads.settings.hotSwap.iconHud.title")}
          />
        </div>
      )}
      {((enabled && iconHud) || (gameRunning && hudMounted)) && (
        <p className='flex items-center gap-2 text-amber-600 text-xs dark:text-amber-400'>
          <WarningIcon aria-hidden className='size-4 shrink-0' />
          {t("squads.settings.hotSwap.iconHud.ranked")}
        </p>
      )}
      <NextMatchConfirmation onOpenChange={setConfirming} open={confirming} />
    </div>
  );
};
