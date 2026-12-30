import { usePersistedStore } from "@/lib/store";
import type { DesiredOverlay } from "@/types/generated/DesiredOverlay";
import type { PerfStatus } from "@/types/generated/PerfStatus";
import type { ShownTier } from "@/lib/performance/scale";
import { GaugeIcon, WarningIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { Chip } from "./configs/card-parts";
import { TierMark } from "./tier-mark";
import { TurnOffButton } from "./turn-off-button";

export const ActiveStrip = ({
  status,
  desired,
  name,
  tier,
}: {
  status: PerfStatus;
  desired: DesiredOverlay;
  name: string;
  tier: ShownTier | null;
}) => {
  const { t } = useTranslation();
  const configId = desired.request.configId;
  const tweakCount = usePersistedStore(
    (state) => state.perfOverrides[configId]?.length ?? 0,
  );
  const summary = [
    tier && t(`performance.tiers.${tier}.label`),
    status.inSync
      ? t("performance.activeStatus.inFile", { count: desired.counts.applies })
      : t("performance.activeStatus.settings", {
          count: desired.counts.applies,
        }),
    status.video.inEffect > 0 &&
      t("performance.activeStatus.videoInFile", {
        count: status.video.inEffect,
      }),
    tweakCount > 0 &&
      t("performance.activeStatus.tweaks", { count: tweakCount }),
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <section
      aria-label={t("performance.activeStatus.label")}
      className='flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border bg-card px-4 py-3.5'>
      <div className='flex size-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary'>
        {tier ? (
          <TierMark className='size-7' tier={tier} />
        ) : (
          <GaugeIcon aria-hidden className='size-5' weight='duotone' />
        )}
      </div>
      <div className='min-w-0 flex-1'>
        <p className='text-muted-foreground text-xs'>
          {t("performance.activeStatus.current")}
        </p>
        <div className='flex flex-wrap items-center gap-2'>
          <h2 className='truncate font-semibold text-base'>{name}</h2>
          {!status.inSync && (
            <Chip icon={<WarningIcon aria-hidden />} tone='warning'>
              {t("performance.activeStatus.notWritten")}
            </Chip>
          )}
        </div>
        <p className='mt-0.5 text-muted-foreground text-sm'>{summary}</p>
      </div>
      <TurnOffButton name={name} />
    </section>
  );
};
