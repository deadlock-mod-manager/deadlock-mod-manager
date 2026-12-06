import type { SquadMember } from "@deadlock-mods/shared";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { activityLabel } from "@/lib/squads/activity-label";
import { type MemberStatus, memberStatus } from "@/lib/squads/presence";
import { cn } from "@/lib/utils";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const offlineLabel = (
  t: TFunction,
  lastSeenAt: string | null | undefined,
  now: number,
): string => {
  if (!lastSeenAt) return t("squads.member.offline");
  const away = Math.max(0, now - Date.parse(lastSeenAt));
  if (away >= DAY_MS) {
    return t("squads.redesign.b.presence.offlineDays", {
      count: Math.floor(away / DAY_MS),
    });
  }
  if (away >= HOUR_MS) {
    return t("squads.redesign.b.presence.offlineHours", {
      count: Math.floor(away / HOUR_MS),
    });
  }
  return t("squads.redesign.b.presence.offlineMinutes", {
    count: Math.max(1, Math.floor(away / MINUTE_MS)),
  });
};

const statusLabel = (
  t: TFunction,
  member: SquadMember,
  status: MemberStatus,
  now: number,
): string => {
  if (status === "playing") {
    const label = activityLabel(member.activity);
    return t(label.key, { hero: label.hero });
  }
  if (status === "online") return t("squads.member.online");
  return offlineLabel(t, member.lastSeenAt, now);
};

export const MemberRowPresence = ({ member }: { member: SquadMember }) => {
  const { t } = useTranslation();
  const now = Date.now();
  const status = memberStatus(member.lastSeenAt, member.inGame, now);
  if (status === "unknown" && !member.playingWithMe) return null;

  return (
    <div className='flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs leading-[15px]'>
      {status !== "unknown" && (
        <>
          <span
            aria-hidden='true'
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              status === "offline"
                ? "bg-muted-foreground/60"
                : "bg-signal-good",
            )}
          />
          <span className='truncate'>
            {statusLabel(t, member, status, now)}
          </span>
        </>
      )}
      {member.playingWithMe && (
        <span className='shrink-0 whitespace-nowrap rounded-full border border-foreground/20 px-1.5 py-px font-semibold text-[11px] text-foreground/80 leading-[14px]'>
          {t("friends.playingWithYou")}
        </span>
      )}
    </div>
  );
};
