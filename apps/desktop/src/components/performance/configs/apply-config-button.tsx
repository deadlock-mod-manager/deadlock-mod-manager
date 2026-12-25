import { Button } from "@deadlock-mods/ui/components/button";
import { CheckIcon } from "@phosphor-icons/react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useStoredRequestOptions } from "@/hooks/performance/use-perf-config-list";
import { useApplyPerfConfig } from "@/hooks/performance/use-perf-mutations";
import { usePerfStatus } from "@/hooks/performance/use-perf-queries";
import {
  type ApplicableConfig,
  applicableConfigId,
  applyRequestFor,
  applySourceFor,
} from "@/lib/performance/config-list";
import { sameApplyOptions } from "@/lib/performance/overrides";
import { usePersistedStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { justApplied } from "../just-applied";

type ApplyConfigButtonProps = {
  config: ApplicableConfig;
  entryPoint: "card" | "details";
  size?: "sm" | "default";
  /** The config's name as its row shows it, to tell many of these buttons apart. */
  rowName?: string;
};

/**
 * Applies a config with the user's saved tweaks for it. Shows "Applied" for
 * the active config, or "Apply changes" when its tweaks changed since.
 */
export const ApplyConfigButton = ({
  config,
  entryPoint,
  size = "sm",
  rowName,
}: ApplyConfigButtonProps) => {
  const { t } = useTranslation();
  const configId = applicableConfigId(config);
  const options = useStoredRequestOptions(configId);
  const userConfigs = usePersistedStore((state) => state.perfUserConfigs);
  const { data: status } = usePerfStatus();
  const applyMutation = useApplyPerfConfig();
  const appliedHereRef = useRef(false);
  // The button gives way to the "Applied" label, which would drop focus.
  const keepFocus = (applied: HTMLSpanElement | null) => {
    if (!applied || !appliedHereRef.current) return;
    appliedHereRef.current = false;
    if (document.activeElement === document.body) applied.focus();
  };

  const desired = status?.desired ?? null;
  const isActive = desired?.request.configId === configId;
  const hasChanges =
    isActive && desired !== null && !sameApplyOptions(desired.request, options);
  const gameUnavailable =
    status !== undefined && (!status.gamePathSet || !status.gameinfoFound);

  if (isActive && !hasChanges) {
    return (
      <span
        className={cn(
          "inline-flex h-8 items-center gap-1 rounded-md px-2.5 font-medium text-primary text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
          entryPoint === "details" && "border border-primary/40 bg-primary/10",
        )}
        ref={keepFocus}
        tabIndex={-1}>
        <svg
          aria-hidden
          className={cn(
            "size-3.5",
            justApplied(desired.appliedAt) && "perf-draw",
          )}
          fill='none'
          key={desired.appliedAt}
          stroke='currentColor'
          strokeLinecap='round'
          strokeLinejoin='round'
          strokeWidth='24'
          viewBox='0 0 256 256'>
          <polyline pathLength='1' points='40,144 96,200 224,72' />
        </svg>
        {t("performance.configs.applied")}
      </span>
    );
  }

  const label = hasChanges
    ? t("performance.configs.applyChanges")
    : t("performance.configs.apply");

  return (
    <Button
      aria-label={rowName && `${label} ${rowName}`}
      disabled={gameUnavailable}
      icon={
        entryPoint === "details" ? (
          <CheckIcon aria-hidden weight='bold' />
        ) : undefined
      }
      isLoading={applyMutation.isPending}
      onClick={() => {
        appliedHereRef.current = true;
        applyMutation.mutate({
          request: applyRequestFor(config, options),
          source: applySourceFor(configId, userConfigs),
          entryPoint,
        });
      }}
      size={size}
      variant={entryPoint === "details" ? "default" : "outline"}>
      {label}
    </Button>
  );
};
