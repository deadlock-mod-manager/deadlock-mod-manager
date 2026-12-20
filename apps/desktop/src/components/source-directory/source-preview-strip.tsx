import { cn } from "@deadlock-mods/ui/lib/utils";
import { isNativeSourceImage } from "@/lib/mod-sources";
import { isHttpsUrl } from "@/lib/source-directory/utils";

const COLUMNS = ["", "grid-cols-1", "grid-cols-2", "grid-cols-3"];

export const SourcePreviewStrip = ({
  urls,
  className,
}: {
  urls: string[];
  className?: string;
}) => {
  const images = urls
    .filter((url) => isHttpsUrl(url) || isNativeSourceImage(url))
    .slice(0, COLUMNS.length - 1);
  return (
    <div
      aria-hidden
      className={cn("relative h-28 overflow-hidden bg-muted/40", className)}>
      {images.length > 0 && (
        <div className={cn("grid size-full", COLUMNS[images.length])}>
          {images.map((url) => (
            <img
              alt=''
              className='size-full object-cover transition-transform duration-700 ease-[var(--ease-dmm-smooth)] group-hover:scale-[1.04]'
              decoding='async'
              key={url}
              loading='lazy'
              referrerPolicy='no-referrer'
              src={url}
            />
          ))}
        </div>
      )}
      <div className='absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-card to-transparent' />
    </div>
  );
};
