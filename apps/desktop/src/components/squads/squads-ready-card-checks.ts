import type { Squad } from "@deadlock-mods/shared";
import type { TFunction } from "i18next";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useShallow } from "zustand/react/shallow";
import { useLiveBridge } from "@/hooks/use-live-bridge";
import { isDownloadInProgress } from "@/lib/download/status";
import { nextMatchSkinsOn } from "@/lib/squads/active-sync-server";
import { HOT_SWAP_TOGGLE_ID } from "@/lib/squads/hot-swap-toggle";
import { awaitsDownload } from "@/lib/squads/launch-missing-skins";
import { loadoutSkins } from "@/lib/squads/loadout-skins";
import {
  isProposalAccepted,
  type SquadProposal,
  useSquadProposals,
} from "@/lib/squads/reception";
import { dismissedKey } from "@/lib/squads/reconcile";
import { type State, usePersistedStore } from "@/lib/store";
import { selectMemberReception } from "@/lib/store/slices/sync-server";
import type { BridgeStatus } from "@/types/generated/BridgeStatus";
import type { ReadyCheck } from "./squads-ready-card-types";

type Answers = {
  proposals: readonly SquadProposal[];
  accepted: ReadonlySet<string>;
};

type ReceptionSettings = Pick<
  State,
  | "memberReception"
  | "receptionDefault"
  | "askOnlySquads"
  | "keepOwnSkinHeroes"
  | "dismissedFriendSkins"
>;

const answerKey = (memberId: string, remoteId: string) =>
  `${memberId}:${remoteId}`;

/** Friends' skins that go on without asking: auto members' picks and the offers the user accepted. */
const skinsToHave = (
  squads: readonly Squad[],
  steamId: string,
  settings: ReceptionSettings,
  { proposals, accepted }: Answers,
): string[] => {
  const keptHeroes = new Set(settings.keepOwnSkinHeroes);
  const acceptedOffers = new Set(
    proposals
      .filter((proposal) => isProposalAccepted(accepted, proposal))
      .map((proposal) => answerKey(proposal.memberId, proposal.remoteId)),
  );
  const ids = new Set<string>();
  for (const squad of squads) {
    for (const member of squad.members) {
      if (member.steamId === steamId || !member.sharesSkins) continue;
      const mode = selectMemberReception(settings, squad.id, member.steamId);
      if (mode === "ignore") continue;
      for (const { heroKey, mod } of loadoutSkins(member.loadout?.loadout)) {
        if (
          keptHeroes.has(heroKey) ||
          settings.dismissedFriendSkins[
            dismissedKey(member.steamId, heroKey, mod.remoteId)
          ]
        ) {
          continue;
        }
        if (
          mode === "auto" ||
          acceptedOffers.has(answerKey(member.steamId, mod.remoteId))
        ) {
          ids.add(mod.remoteId);
        }
      }
    }
  }
  return [...ids].sort();
};

const matchTrackingCheck = (
  t: TFunction,
  status: BridgeStatus | null,
  install: () => void,
  installing: boolean,
): ReadyCheck => {
  const id = "matchTracking";
  const prefix = "squads.redesign.b.ready.matchTracking";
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

type DownloadCounts = { total: number; downloading: number; missing: number };

const downloadsCheck = (
  t: TFunction,
  { total, downloading, missing }: DownloadCounts,
  state: Pick<State, "downloadInBackground" | "launchMissingSkins">,
): ReadyCheck => {
  const id = "downloads";
  const prefix = "squads.redesign.b.ready.downloads";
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
export const useReadyChecks = (
  squads: readonly Squad[],
  steamId: string,
): ReadyCheck[] => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const bridge = useLiveBridge();
  const proposals = useSquadProposals((s) => s.proposals);
  const accepted = useSquadProposals((s) => s.accepted);
  const betweenMatches = usePersistedStore(nextMatchSkinsOn);
  const preferences = usePersistedStore(
    useShallow((state) => ({
      downloadInBackground: state.downloadInBackground,
      launchMissingSkins: state.launchMissingSkins,
    })),
  );
  const memberReception = usePersistedStore((state) => state.memberReception);
  const receptionDefault = usePersistedStore((state) => state.receptionDefault);
  const askOnlySquads = usePersistedStore((state) => state.askOnlySquads);
  const keepOwnSkinHeroes = usePersistedStore(
    (state) => state.keepOwnSkinHeroes,
  );
  const dismissedFriendSkins = usePersistedStore(
    (state) => state.dismissedFriendSkins,
  );
  const localMods = usePersistedStore((state) => state.localMods);
  const counts = useMemo((): DownloadCounts => {
    const ids = skinsToHave(
      squads,
      steamId,
      {
        memberReception,
        receptionDefault,
        askOnlySquads,
        keepOwnSkinHeroes,
        dismissedFriendSkins,
      },
      { proposals, accepted },
    );
    const statuses = new Map(
      localMods.map((mod) => [mod.remoteId, mod.status]),
    );
    let downloading = 0;
    let missing = 0;
    for (const remoteId of ids) {
      const status = statuses.get(remoteId);
      if (status !== undefined && isDownloadInProgress(status)) downloading++;
      if (awaitsDownload(status)) missing++;
    }
    return { total: ids.length, downloading, missing };
  }, [
    squads,
    steamId,
    memberReception,
    receptionDefault,
    askOnlySquads,
    keepOwnSkinHeroes,
    dismissedFriendSkins,
    localMods,
    proposals,
    accepted,
  ]);
  const prefix = "squads.redesign.b.ready.betweenMatches";

  return [
    matchTrackingCheck(
      t,
      bridge.status,
      () => bridge.install.mutate(),
      bridge.install.isPending,
    ),
    downloadsCheck(t, counts, preferences),
    betweenMatches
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
            onClick: () => navigate(`#${HOT_SWAP_TOGGLE_ID}`),
          },
        },
  ];
};
