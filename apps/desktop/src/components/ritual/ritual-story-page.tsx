import { useTranslation } from "react-i18next";
import { RitualPage } from "./ritual-page";
import type { StoryPage } from "./ritual-story-pages";

/** One page of the story in its frame, playing (`active`) or in its finished state. */
export const RitualStoryPage = ({
  entry,
  index,
  count,
  active,
}: {
  entry: StoryPage;
  index: number;
  count: number;
  active: boolean;
}) => {
  const { t } = useTranslation();
  return (
    <RitualPage
      art={entry.art?.(active)}
      count={count}
      fullBleed={entry.fullBleed}
      hero={entry.hero}
      index={index}
      objective={entry.objective && t(entry.objective)}
      tone={entry.tone}>
      {entry.render(active)}
    </RitualPage>
  );
};
