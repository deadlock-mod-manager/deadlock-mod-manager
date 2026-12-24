import { WarningIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { LOGO_IMAGE_KEY } from "@/lib/game-presence/constants";

// Bundled copy of the logo uploaded to the Discord application.
const LOGO_URL = "/brand/discord-presence.png";

interface PresenceArtProps {
  /** Image key as sent to Discord: a link or the logo's name. */
  imageKey: string;
  onLoadResult?: (loaded: boolean) => void;
}

const LoadedArt = ({ imageKey, onLoadResult }: PresenceArtProps) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span className='flex size-full items-center justify-center rounded-[inherit] bg-white/10 text-white/60'>
        <WarningIcon aria-hidden className='size-1/3' />
      </span>
    );
  }
  return (
    <img
      alt=''
      className='size-full rounded-[inherit] object-cover'
      onError={() => {
        setFailed(true);
        onLoadResult?.(false);
      }}
      onLoad={() => onLoadResult?.(true)}
      referrerPolicy='no-referrer'
      src={imageKey === LOGO_IMAGE_KEY ? LOGO_URL : imageKey}
    />
  );
};

/** Remounts for each image so a failed one can load again. */
export const PresenceArt = (props: PresenceArtProps) => (
  <LoadedArt key={props.imageKey} {...props} />
);
