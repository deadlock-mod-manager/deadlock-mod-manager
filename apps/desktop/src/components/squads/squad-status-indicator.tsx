import {
  ForbiddenError,
  UnauthorizedError,
} from "@deadlock-mods/common/client-errors";
import { UsersThreeIcon, WarningIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { StatusIndicator } from "@/components/layout/bottom-bar/status-indicator";
import { activityLabel } from "@/lib/squads/activity-label";
import { memberLabel } from "@/lib/squads/member-label";
import { useSquadActivity } from "@/lib/squads/squad-activity";
import { squadStatusView } from "@/lib/squads/squad-status";
import { listSquads } from "@/lib/squads/squads-api";
import { SQUADS_POLL_INTERVAL_MS, squadsKey } from "@/lib/squads/use-squads";
import { usePersistedStore } from "@/lib/store";
import { useSyncLoginStatus } from "@/lib/sync/use-sync-auth";
import { cn } from "@/lib/utils";

const TONE_CLASS = {
  muted: "text-muted-foreground",
  ok: "text-status-ok",
  busy: "text-blue-500",
  warning: "text-yellow-500",
  accent: "text-primary",
} as const;

export function SquadStatusIndicator({ serverUrl }: { serverUrl: string }) {
  const { t } = useTranslation();
  const login = useSyncLoginStatus(serverUrl);
  const squads = useQuery({
    queryKey: squadsKey(serverUrl),
    queryFn: () => listSquads(serverUrl),
    enabled: login.data?.signedIn === true,
    refetchInterval: SQUADS_POLL_INTERVAL_MS,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });
  const syncing = useSquadActivity((state) => state.syncing);
  const lastEvent = useSquadActivity((state) => state.events[0] ?? null);
  const sentName = usePersistedStore((state) => state.syncDisplayName);
  const friendSkinsOn = usePersistedStore(
    (state) =>
      state.friendSkinRecords.filter(
        (record) =>
          record.profileId === state.activeProfileId &&
          record.state === "settled",
      ).length,
  );

  const selfSteamId = login.data?.steamId ?? null;
  const self = squads.data
    ?.flatMap((squad) => squad.members)
    .find((member) => member.steamId === selfSteamId);
  const turnedAway =
    squads.error instanceof UnauthorizedError ||
    squads.error instanceof ForbiddenError;
  const view = squadStatusView({
    serverUrl,
    signedIn: login.data ? login.data.signedIn && !turnedAway : null,
    selfSteamId,
    displayName: sentName ?? (self ? memberLabel(self) : null),
    failed: squads.isError && !turnedAway,
    syncing,
    squads: squads.data,
    lastSyncAt: squads.dataUpdatedAt || null,
    friendSkinsOn,
    lastEvent,
    now: Date.now(),
  });

  return (
    <StatusIndicator
      className={cn(TONE_CLASS[view.tone])}
      icon={view.icon === "warning" ? WarningIcon : UsersThreeIcon}
      to='/squads'
      tooltip={
        <>
          {view.lines.map((line) => (
            <p key={line.key}>{t(line.key, line.params)}</p>
          ))}
          {view.playingFriends.map((member) => {
            const label = activityLabel(member.activity);
            return (
              <p key={member.steamId}>
                {t("squadStatus.friendActivity", {
                  name: memberLabel(member),
                  activity: t(label.key, { hero: label.hero }),
                })}
              </p>
            );
          })}
          {view.lastEvent && (
            <p>
              {t("squadStatus.lastEvent", {
                event: t(view.lastEvent.key, view.lastEvent.params),
              })}
            </p>
          )}
        </>
      }
    />
  );
}
