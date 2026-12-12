import { cn } from "@deadlock-mods/ui/lib/utils";
import { heroCardImage } from "@/lib/foundry-default-skins";

const portraits = [
  {
    hero: "Wraith",
    backdrop: "bg-[#8e506b]",
    crop: "-scale-x-100 object-[center_33%]",
  },
  { hero: "Infernus", backdrop: "bg-[#b45a30]", crop: "object-[center_35%]" },
  {
    hero: "Abrams",
    backdrop: "bg-[#39666e]",
    crop: "-scale-x-100 object-[center_39%]",
  },
];

export const ForgePreview = () => (
  <div
    aria-hidden
    className='relative aspect-[3/1] max-h-56 min-h-28 w-full overflow-hidden bg-card'>
    <div className='absolute inset-y-0 -inset-x-5 grid -skew-x-12 grid-cols-3 gap-0.5'>
      {portraits.map(({ hero, backdrop, crop }) => (
        <div key={hero} className={cn("relative overflow-hidden", backdrop)}>
          <div className='absolute inset-0 bg-[radial-gradient(#190e103d_1px,transparent_1px)] bg-size-[4px_4px]' />
          <img
            alt=''
            className={cn(
              "relative h-full w-full skew-x-12 scale-110 object-cover",
              crop,
            )}
            src={heroCardImage(hero)}
          />
        </div>
      ))}
    </div>
    <div className='absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-card to-transparent' />
  </div>
);
