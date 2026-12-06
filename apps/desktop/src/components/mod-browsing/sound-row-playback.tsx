import {
  formatAudioTime,
  useGlobalAudioProgress,
} from "@/hooks/use-global-audio";

type SoundRowPlaybackProps = {
  audioUrl: string;
};

/** Renders as flex items of a `relative` row: the time sits inline, the line pins to the row's bottom edge. */
export const SoundRowPlayback = ({ audioUrl }: SoundRowPlaybackProps) => {
  const { isPlaying, currentTime, duration, progress } =
    useGlobalAudioProgress(audioUrl);

  if (!isPlaying) return null;

  return (
    <>
      <span
        className='shrink-0 font-mono text-primary text-xs tabular-nums'
        data-playing>
        {formatAudioTime(currentTime)}
        {duration > 0 && ` / ${formatAudioTime(duration)}`}
      </span>
      <span
        aria-hidden
        className='pointer-events-none absolute bottom-0 left-0 h-0.5 bg-primary'
        style={{ width: `${progress}%` }}
      />
    </>
  );
};
