import { Button } from "@deadlock-mods/ui/components/button";
import {
  ArrowClockwiseIcon,
  CheckCircleIcon,
  ClockIcon,
  DownloadSimpleIcon,
  GameControllerIcon,
  GearSixIcon,
  HourglassIcon,
  type Icon,
  InfoIcon,
  PauseCircleIcon,
  WarningIcon,
  XCircleIcon,
} from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import type { HotSwapStatus } from "@/lib/squads/hot-swap";
import type { MatchmakingPause } from "@/lib/squads/matchmaking-guard";
import { requestReception } from "@/lib/squads/reception";
import { cn } from "@/lib/utils";

type Tone =
  | "neutral"
  | "info"
  | "success"
  | "warning"
  | "danger"
  | "plain"
  | "removing";

type StatusLine = {
  tone: Tone;
  icon: Icon;
  key: string;
  action?: "settings" | "retry";
};

const FRAMED = "items-center border px-[11px] py-[9px]";

const TONE_CLASSES = {
  neutral: {
    box: `${FRAMED} border-[#A39C9026] bg-[#A39C9010]`,
    icon: "h-4 w-4 text-[#A39C90]",
    text: "text-foreground",
  },
  info: {
    box: `${FRAMED} border-[#9CC3F726] bg-[#9CC3F710]`,
    icon: "h-4 w-4 text-[#9CC3F7]",
    text: "text-foreground",
  },
  success: {
    box: `${FRAMED} border-[#7DD3A026] bg-[#7DD3A010]`,
    icon: "h-4 w-4 text-[#7DD3A0]",
    text: "text-foreground",
  },
  warning: {
    box: `${FRAMED} border-[rgb(var(--squad-warning)/0.149)] bg-[rgb(var(--squad-warning)/0.063)]`,
    icon: "h-4 w-4 text-[rgb(var(--squad-warning))]",
    text: "text-foreground",
  },
  danger: {
    box: `${FRAMED} border-[rgb(var(--squad-danger)/0.149)] bg-[rgb(var(--squad-danger)/0.063)]`,
    icon: "h-4 w-4 text-[rgb(var(--squad-danger))]",
    text: "text-foreground",
  },
  plain: {
    box: `${FRAMED} border-[#FFFFFF14] bg-[#FFFFFF08]`,
    icon: "h-4 w-4 text-[#CFC8BC]",
    text: "text-foreground",
  },
  removing: {
    box: "items-start bg-[#FFFFFF08] px-3 py-2.5",
    icon: "h-[15px] w-[15px] text-muted-foreground",
    text: "text-muted-foreground",
  },
} satisfies Record<Tone, { box: string; icon: string; text: string }>;

const STATUS = "squads.settings.hotSwap.status";

const PAUSED_LINE = {
  matchmaking: {
    tone: "warning",
    icon: PauseCircleIcon,
    key: `${STATUS}.paused`,
  },
  noConsoleLog: {
    tone: "warning",
    icon: WarningIcon,
    key: `${STATUS}.pausedNoLog`,
    action: "settings",
  },
} satisfies Record<MatchmakingPause, StatusLine>;

export const hasStatusWhileOff = (status: HotSwapStatus | null) =>
  status?.kind === "failed" || status?.kind === "removing";

const statusLine = (
  enabled: boolean,
  gameRunning: boolean,
  status: HotSwapStatus | null,
): StatusLine | null => {
  if (!enabled) {
    if (status?.kind === "failed") {
      return {
        tone: "danger",
        icon: XCircleIcon,
        key: `${STATUS}.cleanupFailed`,
        action: "retry",
      };
    }
    return status?.kind === "removing"
      ? { tone: "removing", icon: InfoIcon, key: `${STATUS}.removing` }
      : null;
  }
  if (!gameRunning) {
    return {
      tone: "neutral",
      icon: GameControllerIcon,
      key: `${STATUS}.gameClosed`,
    };
  }
  switch (status?.kind) {
    case undefined:
    case "nothing":
    case "removing":
      return { tone: "info", icon: HourglassIcon, key: `${STATUS}.waiting` };
    case "applied":
      return {
        tone: "success",
        icon: CheckCircleIcon,
        key:
          status.hideout.kind === "pending"
            ? `${STATUS}.appliedHideoutLater`
            : `${STATUS}.applied`,
      };
    case "inUse":
      return {
        tone: "info",
        icon: HourglassIcon,
        key: "squads.advanced.hotSwapStatus.inUse",
      };
    case "needsDownload":
      return {
        tone: "info",
        icon: DownloadSimpleIcon,
        key: "squads.advanced.hotSwapStatus.needsDownload",
      };
    case "paused":
      return PAUSED_LINE[status.reason];
    case "refused":
      return {
        tone: "warning",
        icon: ClockIcon,
        key: `squadStatus.events.hotSwapRefused.${status.reason}`,
      };
    case "failed":
      return {
        tone: "danger",
        icon: XCircleIcon,
        key: `${STATUS}.failed`,
        action: "retry",
      };
  }
};

type NextMatchStatusProps = {
  enabled: boolean;
  gameRunning: boolean;
  status: HotSwapStatus | null;
};

export const NextMatchStatus = ({
  enabled,
  gameRunning,
  status,
}: NextMatchStatusProps) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const retry = useMutation({ mutationFn: () => requestReception("change") });
  const line = statusLine(enabled, gameRunning, status);
  if (!line) return null;
  const tone = TONE_CLASSES[line.tone];
  const StatusIcon = line.icon;

  return (
    <div className={cn("flex gap-2.5 rounded-[10px]", tone.box)}>
      <StatusIcon className={cn("shrink-0", tone.icon)} />
      <p
        className={cn("min-w-0 flex-1 text-xs leading-[1.45]", tone.text)}
        role='status'>
        {t(line.key, {
          heroes: status?.kind === "applied" ? status.heroes.join(", ") : "",
        })}
      </p>
      {line.action === "settings" && (
        <Button
          className='shrink-0 gap-2 rounded-[8px] border-border px-[13px] font-semibold shadow-none'
          onClick={() =>
            navigate("/settings", { state: { activeTab: "launch-options" } })
          }
          size='sm'
          variant='outline'>
          <GearSixIcon className='h-4 w-4' />
          {t(`${STATUS}.turnOn`)}
        </Button>
      )}
      {line.action === "retry" && (
        <Button
          className='shrink-0 gap-2 rounded-[8px] border-border px-[13px] font-semibold shadow-none'
          disabled={retry.isPending}
          onClick={() => retry.mutate()}
          size='sm'
          variant='outline'>
          <ArrowClockwiseIcon className='h-4 w-4' />
          {t(`${STATUS}.tryAgain`)}
        </Button>
      )}
    </div>
  );
};
