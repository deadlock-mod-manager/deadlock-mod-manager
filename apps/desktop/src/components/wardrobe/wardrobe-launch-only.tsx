import { Button } from "@deadlock-mods/ui/components/button";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import type { SquadsLaunchOnly } from "@/types/generated/SquadsLaunchOnly";
import type { SquadsLaunchOnlyGroup } from "@/types/generated/SquadsLaunchOnlyGroup";

const families = (t: TFunction, groups: readonly SquadsLaunchOnlyGroup[]) =>
  groups
    .map(({ family, files }) =>
      t(`wardrobe.launchOnly.family.${family}`, { count: files }),
    )
    .join(", ");

/** What a pick cannot change before the game restarts. Nothing when it changes everything. */
export const WardrobeLaunchOnly = ({
  launchOnly,
  failed,
}: {
  launchOnly: SquadsLaunchOnly | null | undefined;
  failed: boolean;
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  if (failed) {
    return (
      <p className='pl-5 text-muted-foreground text-xs'>
        {t("wardrobe.launchOnly.checkFailed")}
      </p>
    );
  }
  if (!launchOnly) return null;
  const { kept, waiting, untracked } = launchOnly;
  if (kept.length === 0 && waiting.length === 0 && untracked.length === 0) {
    return null;
  }

  return (
    <div className='flex flex-col gap-0.5 pl-5 text-muted-foreground text-xs'>
      {kept.length > 0 && (
        <p>{t("wardrobe.launchOnly.kept", { families: families(t, kept) })}</p>
      )}
      {waiting.length > 0 && (
        <p>
          {t("wardrobe.launchOnly.waiting", {
            families: families(t, waiting),
          })}
        </p>
      )}
      {untracked.length > 0 && (
        <p>
          {t("wardrobe.launchOnly.untracked", {
            count: untracked.length,
            paks: untracked.join(", "),
          })}{" "}
          <Button
            className='h-auto p-0 text-xs'
            onClick={() =>
              navigate("/settings", { state: { activeTab: "tools" } })
            }
            size='sm'
            variant='link'>
            {t("repairModFolder.action")}
          </Button>
        </p>
      )}
    </div>
  );
};
