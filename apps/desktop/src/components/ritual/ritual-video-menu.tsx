import { Button } from "@deadlock-mods/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@deadlock-mods/ui/components/dropdown-menu";
import {
  CaretDownIcon,
  FilmSlateIcon,
  LightningIcon,
  RecordIcon,
  VideoCameraIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";

export type RitualVideoKind = "quick" | "full";

const OPTIONS = [
  { kind: "quick", Icon: LightningIcon },
  { kind: "full", Icon: FilmSlateIcon },
] satisfies { kind: RitualVideoKind; Icon: typeof LightningIcon }[];

/** The ways to get The Ritual as a video: filmed by the app, quick or full, or recorded by the user. */
export const RitualVideoMenu = ({
  disabled,
  label,
  onFilm,
  onRecord,
}: {
  disabled: boolean;
  /** Shown on the button instead of its name while a video is being made. */
  label?: string;
  onFilm: (kind: RitualVideoKind) => void;
  onRecord: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <Button size='sm' variant='outline'>
          <VideoCameraIcon />
          {label ?? t("ritual.story.video")}
          <CaretDownIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end' className='w-80'>
        {OPTIONS.map(({ kind, Icon }) => (
          <DropdownMenuItem
            className='items-start gap-3 py-2'
            key={kind}
            onSelect={() => onFilm(kind)}>
            <Icon className='mt-0.5 size-4 shrink-0' />
            <VideoOption kind={kind} />
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className='items-start gap-3 py-2'
          onSelect={onRecord}>
          <RecordIcon className='mt-0.5 size-4 shrink-0' />
          <VideoOption kind='record' />
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

const VideoOption = ({ kind }: { kind: RitualVideoKind | "record" }) => {
  const { t } = useTranslation();
  return (
    <span className='flex flex-col gap-0.5'>
      <span className='font-medium'>{t(`ritual.story.videos.${kind}`)}</span>
      <span className='text-muted-foreground text-xs'>
        {t(`ritual.story.videos.${kind}Hint`)}
      </span>
    </span>
  );
};
