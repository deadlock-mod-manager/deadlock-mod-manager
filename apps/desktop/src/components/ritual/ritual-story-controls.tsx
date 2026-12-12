import { Button } from "@deadlock-mods/ui/components/button";
import {
  CameraIcon,
  CaretLeftIcon,
  CaretRightIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

const REVEAL =
  "opacity-0 transition-opacity duration-300 group-hover/story:opacity-100 focus-visible:opacity-100 motion-reduce:transition-none";

/** Shown over the story while the pointer is on it: the turns, where you are, and a save of the page. */
export const RitualStoryControls = ({
  index,
  count,
  saving,
  onTurn,
  onSavePage,
}: {
  index: number;
  count: number;
  saving: boolean;
  onTurn: (step: number) => void;
  onSavePage: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <>
      {index > 0 && (
        <Button
          aria-label={t("ritual.story.previous")}
          className={cn(
            "absolute top-1/2 left-3 -translate-y-1/2 rounded-full bg-background/70",
            REVEAL,
          )}
          onClick={() => onTurn(-1)}
          size='icon'
          variant='ghost'>
          <CaretLeftIcon />
        </Button>
      )}
      {index < count - 1 && (
        <Button
          aria-label={t("ritual.story.next")}
          className={cn(
            "absolute top-1/2 right-3 -translate-y-1/2 rounded-full bg-background/70",
            REVEAL,
          )}
          onClick={() => onTurn(1)}
          size='icon'
          variant='ghost'>
          <CaretRightIcon />
        </Button>
      )}
      <div
        className={cn(
          "absolute right-3 bottom-3 flex items-center gap-1 rounded-full bg-background/70 py-1 pr-1 pl-3",
          REVEAL,
          "focus-within:opacity-100",
        )}>
        <span className='text-muted-foreground text-xs tabular-nums'>
          {index + 1} / {count}
        </span>
        <Button
          aria-label={t("ritual.story.savePage")}
          className='size-8 rounded-full'
          disabled={saving}
          onClick={onSavePage}
          size='icon'
          title={t("ritual.story.savePage")}
          variant='ghost'>
          <CameraIcon />
        </Button>
      </div>
    </>
  );
};
