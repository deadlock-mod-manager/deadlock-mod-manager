import type { GameActivity } from "@deadlock-mods/shared";
import { Gamepad2 } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { activityLabel } from "@/lib/squads/activity-label";

export const MemberActivity = ({
  activity,
}: {
  activity: GameActivity | null | undefined;
}) => {
  const { t } = useTranslation();
  const label = activityLabel(activity);

  return (
    <span className='flex min-w-0 items-center gap-1 text-muted-foreground text-xs'>
      {label.hero ? (
        <HeroIcon className='size-4 shrink-0' hero={label.hero} />
      ) : (
        <Gamepad2 aria-hidden='true' className='size-4 shrink-0' />
      )}
      <span className='truncate'>{t(label.key, { hero: label.hero })}</span>
    </span>
  );
};
