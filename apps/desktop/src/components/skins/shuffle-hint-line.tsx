import { Button } from "@deadlock-mods/ui/components/button";
import { Info, Pause, Play, Shuffle } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import { HintLine } from "@/components/skins/hint-line";
import { RANDOMIZER_MIN_POOL } from "@/lib/mods/skin-randomizer";

interface ShuffleHintLineProps {
  hero: string;
  /** Skins and the default look ticked for the hero. */
  count: number;
  hasDefault: boolean;
  paused: boolean;
  disabled: boolean;
  allTicked: boolean;
  onResume: () => void;
  onSelectAll: () => void;
}

export const ShuffleHintLine = ({
  hero,
  count,
  hasDefault,
  paused,
  disabled,
  allTicked,
  onResume,
  onSelectAll,
}: ShuffleHintLineProps) => {
  const { t } = useTranslation();
  if (paused) {
    return (
      <HintLine
        action={
          <Button
            disabled={disabled}
            icon={<Play />}
            onClick={onResume}
            size='sm'>
            {t("skins.shuffle.resume")}
          </Button>
        }
        detail={t("skins.hint.pausedDetail")}
        icon={<Pause />}
        title={t("skins.hint.paused")}
      />
    );
  }
  const missing = RANDOMIZER_MIN_POOL - count;
  const selectAll = (
    <Button
      disabled={disabled || allTicked}
      onClick={onSelectAll}
      size='sm'
      variant='ghost'>
      {t("skins.shuffle.selectAll")}
    </Button>
  );
  return missing > 0 ? (
    <HintLine
      action={selectAll}
      detail={t("skins.hint.tickMoreDetail")}
      icon={<Info />}
      title={t("skins.hint.tickMore", { count: missing })}
      tone='warning'
    />
  ) : (
    <HintLine
      action={selectAll}
      detail={t("skins.hint.tickDetail", { hero })}
      icon={<Shuffle />}
      title={
        hasDefault
          ? t("skins.hint.poolWithDefault", { count: count - 1 })
          : t("skins.hint.pool", { count })
      }
      tone='shuffle'
    />
  );
};
