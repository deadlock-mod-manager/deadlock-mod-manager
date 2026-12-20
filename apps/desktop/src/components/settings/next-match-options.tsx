import { WarningIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useGameRunning } from "@/hooks/use-mod-health";
import { isSquadsHud } from "@/lib/constants";
import { nextMatchSkinsOn } from "@/lib/next-match-skins";
import { useHotSwapStatus } from "@/lib/squads/hot-swap";
import { usePersistedStore } from "@/lib/store";
import { ModStatus } from "@/types/mods";
import { NextMatchStatus } from "./next-match-status";
import { SettingToggleRow } from "./setting-row";

/** Hero Skin Portraits stays loaded until Deadlock restarts, even with swaps off. */
const useRankedHudWarning = () => {
  const enabled = usePersistedStore(nextMatchSkinsOn);
  const iconHud = usePersistedStore((state) => state.squadsIconHud);
  const gameRunning = useGameRunning();
  const hudMounted = usePersistedStore((state) =>
    state.localMods.some(
      (mod) =>
        isSquadsHud(mod) &&
        mod.status === ModStatus.Installed &&
        state.isModEnabledInCurrentProfile(mod.remoteId),
    ),
  );
  return (enabled && iconHud) || (gameRunning && hudMounted);
};

export const NextMatchOptions = ({
  compact = false,
}: {
  compact?: boolean;
}) => {
  const { t } = useTranslation();
  const enabled = usePersistedStore(nextMatchSkinsOn);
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
  const gameRunning = useGameRunning();
  const rankedWarning = useRankedHudWarning();

  return (
    <>
      <NextMatchStatus
        enabled={enabled}
        gameRunning={gameRunning}
        status={status}
      />
      {enabled && (
        <div
          className={
            compact
              ? "flex flex-col gap-3 border-primary/20 border-l pl-3"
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
      {rankedWarning && (
        <p className='flex items-center gap-2 text-amber-600 text-xs dark:text-amber-400'>
          <WarningIcon aria-hidden className='size-4 shrink-0' />
          {t("squads.settings.hotSwap.iconHud.ranked")}
        </p>
      )}
    </>
  );
};
