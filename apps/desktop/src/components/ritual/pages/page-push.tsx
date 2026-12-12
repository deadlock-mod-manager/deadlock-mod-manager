import { useTranslation } from "react-i18next";
import type { MatchHistoryEntry } from "@/lib/stats/api";
import type { RitualStory } from "@/lib/ritual/story";
import { matchStatus } from "@/lib/stats/derive";
import { formatClock, formatKda, formatThousands } from "@/lib/stats/format";
import { Beat, stagger } from "../ritual-motion";
import {
  ColumnHeading,
  FIGURE_MS,
  SLAM_SETTLE_MS,
  SlamFigure,
} from "../text-columns";

/** The match lines follow once the number has settled. */
const LINES_MS = FIGURE_MS + SLAM_SETTLE_MS;

/** One standout match: a headline number, then what happened in it. */
const StandoutMatch = ({
  story,
  match,
  title,
  figure,
  figureLabel,
  format,
}: {
  story: RitualStory;
  match: MatchHistoryEntry;
  title: string;
  figure: number;
  figureLabel: string;
  format?: (value: number) => string;
}) => {
  const { t, i18n } = useTranslation();
  const hero = story.heroesById.get(match.hero_id);
  const status = matchStatus(match);
  const date = new Date(match.start_time * 1000).toLocaleDateString(
    i18n.language,
    { day: "numeric", month: "long" },
  );
  return (
    <div className='flex flex-1 flex-col gap-8'>
      <ColumnHeading>{title}</ColumnHeading>
      <SlamFigure
        format={format}
        label={figureLabel}
        size='giant'
        value={figure}
      />
      <div className='mt-auto flex flex-col gap-4'>
        <Beat
          as='p'
          className='font-primary text-[26px] leading-[1.02]'
          delay={stagger(0, LINES_MS)}
          role='support'>
          {t(
            status === "win"
              ? "ritual.match.won"
              : status === "notScored"
                ? "ritual.match.notScored"
                : "ritual.match.lost",
            {
              hero: hero?.name ?? "",
              date,
              duration: formatClock(match.match_duration_s),
            },
          )}
        </Beat>
        <Beat
          as='p'
          className='font-mono text-[13px] text-[oklch(0.85_0.03_85/0.8)] tabular-nums'
          delay={stagger(1, LINES_MS)}
          role='support'>
          {formatKda(
            match.player_kills,
            match.player_deaths,
            match.player_assists,
            "/",
          )}
          {"  ·  "}
          {t("ritual.match.souls", {
            souls: formatThousands(match.net_worth),
          })}
        </Beat>
      </div>
    </div>
  );
};

/** Base Guardian: the match where souls came fastest. */
export const PagePush = ({
  story,
  push,
}: {
  story: RitualStory;
  push: NonNullable<RitualStory["ritual"]["biggestPush"]>;
}) => {
  const { t } = useTranslation();
  return (
    <StandoutMatch
      figure={push.soulsPerMinute}
      figureLabel={t("ritual.push.perMinute")}
      format={formatThousands}
      match={push.match}
      story={story}
      title={t("ritual.push.title")}
    />
  );
};

/** Base Guardian: the match with the most kills. */
export const PageKills = ({
  story,
  match,
}: {
  story: RitualStory;
  match: MatchHistoryEntry;
}) => {
  const { t } = useTranslation();
  return (
    <StandoutMatch
      figure={match.player_kills}
      figureLabel={t("ritual.kills.label")}
      match={match}
      story={story}
      title={t("ritual.kills.title")}
    />
  );
};
