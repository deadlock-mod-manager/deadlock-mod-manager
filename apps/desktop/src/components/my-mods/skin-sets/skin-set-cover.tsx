import { cn } from "@/lib/utils";

const MAX_COLLAGE_IMAGES = 4;

interface SkinSetCoverProps {
  images: string[];
  name: string;
  className?: string;
}

export const SkinSetCover = ({
  images,
  name,
  className,
}: SkinSetCoverProps) => {
  const tiles = images.slice(0, MAX_COLLAGE_IMAGES);
  const rows = tiles.length > 2 ? "grid-rows-2" : "grid-rows-1";
  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-0.5 bg-background/60",
        rows,
        className,
      )}>
      {tiles.map((src, index) => (
        <img
          key={src}
          alt={index === 0 ? name : ""}
          className={cn(
            "h-full w-full object-cover",
            tiles.length === 3 && index === 0 && "row-span-2",
          )}
          decoding='async'
          loading='lazy'
          src={src}
        />
      ))}
    </div>
  );
};
