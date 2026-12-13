import { Link } from "react-router";
import { Button } from "@deadlock-mods/ui/components/button";
import { ArrowUUpLeftIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { usePortraitHudActive } from "@/lib/squads/squads-hud-library";
import type { SkinPicker } from "./use-skin-picker";
import { WardrobeBenchStatus } from "./wardrobe-bench-status";
import { WardrobeLaunchOnly } from "./wardrobe-launch-only";
import { WardrobePickStatus } from "./wardrobe-pick-status";
import { BADGE_KEYS } from "./wardrobe-skin-card";

export const SkinPickSummary = ({
  picker,
  inline = false,
}: {
  picker: SkinPicker;
  inline?: boolean;
}) => {
  const { t } = useTranslation();
  const {
    wornName,
    pendingName,
    timing,
    status,
    waitsForClose,
    busy,
    undo,
    benchRuns,
  } = picker;
  const hudActive = usePortraitHudActive();

  return (
    <div
      className='flex min-w-0 flex-col gap-1'
      role='status'
      aria-live='polite'>
      <p className='flex items-center gap-2 text-muted-foreground text-sm'>
        {t("wardrobe.now")}
        <span className='truncate font-medium text-foreground' title={wornName}>
          {wornName}
        </span>
      </p>
      {pendingName && (undo || benchRuns) && (
        <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
          <p className='flex min-w-0 items-center gap-2 text-primary text-sm'>
            <span className='shrink-0'>{t(BADGE_KEYS[timing])}</span>
            <span className='truncate font-semibold' title={pendingName}>
              {pendingName}
            </span>
          </p>
          {undo && (
            <Button
              className='h-6 px-2'
              disabled={busy}
              icon={<ArrowUUpLeftIcon />}
              size='sm'
              onClick={undo}
              variant='outline'>
              {t("wardrobe.undo")}
            </Button>
          )}
        </div>
      )}
      {benchRuns && (
        <>
          <WardrobeBenchStatus
            hero={picker.hero}
            status={status}
            waitsForClose={waitsForClose}
          />
          <Link
            className='text-xs text-primary underline'
            to='/modding?active=1'>
            {t("modding.manage")}
          </Link>
        </>
      )}
      {status && (
        <>
          {/* Inline, the pause shows elsewhere; what stays until restart still shows here. */}
          {!benchRuns && !(inline && picker.pause === status.kind) && (
            <WardrobePickStatus
              inline={inline}
              iconHudLoaded={hudActive && !waitsForClose}
              status={status}
            />
          )}
          <WardrobeLaunchOnly
            failed={picker.launchOnly.isError}
            launchOnly={picker.launchOnly.data}
          />
        </>
      )}
    </div>
  );
};
