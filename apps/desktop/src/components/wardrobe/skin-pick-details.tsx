import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { usePortraitHudActive } from "@/lib/squads/squads-hud-library";
import type { SkinPicker } from "./use-skin-picker";
import { WardrobeBenchStatus } from "./wardrobe-bench-status";
import { WardrobeLaunchOnly } from "./wardrobe-launch-only";
import { WardrobePickStatus } from "./wardrobe-pick-status";

/** How far a pick has got, and what it can't change before a restart. */
export const SkinPickDetails = ({
  picker,
  inline = false,
}: {
  picker: SkinPicker;
  inline?: boolean;
}) => {
  const { t } = useTranslation();
  const { status, waitsForClose, benchRuns } = picker;
  const hudActive = usePortraitHudActive();

  return (
    <>
      {benchRuns && (
        <>
          <WardrobeBenchStatus
            hero={picker.hero}
            status={status}
            waitsForClose={waitsForClose}
          />
          <Link
            className='text-primary text-xs underline'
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
    </>
  );
};
