import { FlaskConical } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import type { PickStatus } from "@/lib/squads/wardrobe";
import { pickStatusText } from "./wardrobe-pick-status";

/** Pauses and a refused hideout copy say when the next map gets the build; the pick's other notes are about the user's own skin. */
const PAUSES: ReadonlySet<PickStatus["kind"]> = new Set([
  "paused",
  "pausedNoLog",
  "pausedMember",
]);

/** That the skin test bench holds the hero, and why its build did not go in. */
export const WardrobeBenchStatus = ({
  hero,
  status,
  waitsForClose,
}: {
  hero: string;
  status: PickStatus | null;
  /** The match's map refused the set, so the build is not in the next map. */
  waitsForClose: boolean;
}) => {
  const { t } = useTranslation();
  const problem =
    status === null
      ? null
      : status.kind === "failed" || (status.kind === "refused" && waitsForClose)
        ? t("wardrobe.bench.problem")
        : status.kind === "refused" || PAUSES.has(status.kind)
          ? pickStatusText(t, status)
          : null;

  return (
    <div className='flex flex-col gap-0.5 text-xs'>
      <p className='flex items-center gap-1.5 font-medium text-foreground/80'>
        <FlaskConical className='h-3.5 w-3.5 shrink-0' />
        {t("wardrobe.bench.holds", { hero })}
      </p>
      {problem && (
        <p className='pl-5 text-amber-600 dark:text-amber-400'>{problem}</p>
      )}
    </div>
  );
};
