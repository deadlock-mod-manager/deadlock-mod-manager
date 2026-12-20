import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useShallow } from "zustand/react/shallow";
import { useLiveBridge } from "@/hooks/use-live-bridge";
import {
  nextMatchSkinsOn,
  nextMatchSkinsSupported,
} from "@/lib/next-match-skins";
import { HOT_SWAP_SETTINGS } from "@/lib/squads/hot-swap-toggle";
import {
  type SquadDownloadCounts,
  useSquadDownloadCounts,
} from "@/lib/squads/readiness";
import { type State, usePersistedStore } from "@/lib/store";
import type { BridgeStatus } from "@/types/generated/BridgeStatus";
import type { ReadyCheck } from "./squads-ready-card-types";

const matchTrackingCheck = (
  t: TFunction,
  status: BridgeStatus | null,
  install: () => void,
  installing: boolean,
): ReadyCheck => {
  const id = "matchTracking";
  const prefix = "squads.home.ready.matchTracking";
  switch (status) {
    case null:
      return {
        id,
        tone: "busy",
        title: t(`${prefix}.checking`),
        detail: t(`${prefix}.detail`),
      };
    case "current":
      return {
        id,
        tone: "ok",
        title: t(`${prefix}.on`),
        detail: t(`${prefix}.detail`),
      };
    case "outdated":
      return {
        id,
        tone: "info",
        title: t(`${prefix}.outdated`),
        detail: t(`${prefix}.outdatedDetail`),
      };
    case "incompatible":
      return {
        id,
        tone: "warn",
        title: t(`${prefix}.incompatible`),
        detail: t(`${prefix}.incompatibleDetail`),
      };
    case "notInstalled":
      return {
        id,
        tone: "warn",
        title: t(`${prefix}.off`),
        detail: t(`${prefix}.detail`),
        action: {
          label: t(`${prefix}.turnOn`),
          onClick: install,
          disabled: installing,
        },
      };
  }
};

const downloadsCheck = (
  t: TFunction,
  { total, downloading, missing }: SquadDownloadCounts,
  state: Pick<State, "downloadInBackground" | "launchMissingSkins">,
): ReadyCheck => {
  const id = "downloads";
  const prefix = "squads.home.ready.downloads";
  if (total === 0) {
    return {
      id,
      tone: "ok",
      title: t(`${prefix}.none`),
      detail: t(`${prefix}.noneDetail`),
    };
  }
  if (downloading > 0) {
    return {
      id,
      tone: "busy",
      title: t(`${prefix}.downloading`, { count: downloading }),
      detail: t(`${prefix}.progress`, {
        ready: total - downloading - missing,
        count: total,
      }),
    };
  }
  if (missing > 0) {
    return {
      id,
      tone: "info",
      title: t(`${prefix}.missing`, { count: missing }),
      detail: state.downloadInBackground
        ? t(`${prefix}.missingBackground`)
        : t(`${prefix}.missingLaunch.${state.launchMissingSkins}`),
    };
  }
  return {
    id,
    tone: "ok",
    title: t(`${prefix}.ready`),
    detail: t(`${prefix}.readyDetail`),
  };
};

/** What stands between the user and friends' skins in their next match. */
export const useReadyChecks = (): ReadyCheck[] => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const bridge = useLiveBridge();
  const betweenMatches = usePersistedStore(nextMatchSkinsOn);
  const preferences = usePersistedStore(
    useShallow((state) => ({
      downloadInBackground: state.downloadInBackground,
      launchMissingSkins: state.launchMissingSkins,
    })),
  );
  const counts = useSquadDownloadCounts();
  const prefix = "squads.home.ready.betweenMatches";

  return [
    matchTrackingCheck(
      t,
      bridge.status,
      () => bridge.install.mutate(),
      bridge.install.isPending,
    ),
    downloadsCheck(t, counts, preferences),
    !nextMatchSkinsSupported()
      ? {
          id: "betweenMatches",
          tone: "info",
          title: t(`${prefix}.off`),
          detail: t("wardrobe.windowsOnly"),
        }
      : betweenMatches
        ? {
            id: "betweenMatches",
            tone: "ok",
            title: t(`${prefix}.on`),
            detail: t(`${prefix}.onDetail`),
          }
        : {
            id: "betweenMatches",
            tone: "info",
            title: t(`${prefix}.off`),
            detail: t(`${prefix}.offDetail`),
            action: {
              label: t(`${prefix}.turnOn`),
              onClick: () => navigate(HOT_SWAP_SETTINGS),
            },
          },
  ];
};
