import { heroCardImage } from "@/lib/foundry-default-skins";

export const WorkshopArt = ({ hero }: { hero?: string | null }) => (
  <div
    aria-hidden
    className='pointer-events-none absolute inset-y-0 right-0 select-none overflow-hidden text-primary modding-art'>
    <svg
      className='absolute top-1/2 right-0 h-full min-h-56 w-full -translate-y-1/2'
      viewBox='0 0 360 224'
      preserveAspectRatio='xMidYMid slice'
      fill='none'
      stroke='currentColor'>
      <defs>
        <pattern
          id='workshop-grid'
          width='24'
          height='24'
          patternUnits='userSpaceOnUse'>
          <path d='M24 0H0V24' opacity='.14' />
          <path d='M0 4V0H4' opacity='.24' />
        </pattern>
      </defs>
      <rect
        width='360'
        height='224'
        stroke='none'
        fill='url(#workshop-grid)'
        className='[mask-image:linear-gradient(to_right,transparent,black_50%)]'
      />
      <g transform='translate(202 160)'>
        <circle r='126' opacity='.24' />
        <circle r='118' strokeDasharray='1 5' strokeWidth='8' opacity='.32' />
        <circle
          r='108'
          fill='currentColor'
          fillOpacity='.08'
          strokeOpacity='.38'
        />
        <path
          d='M-166 0H170M0-157V98M-127-127L98 98M127-127L-98 98'
          opacity='.22'
        />
        <path
          d='M-132 0l6-6 6 6-6 6zM120 0l6-6 6 6-6 6zM0-132l6 6-6 6-6-6z'
          fill='currentColor'
          stroke='none'
          opacity='.7'
        />
      </g>
    </svg>
    {hero && (
      <img
        className='absolute bottom-0 left-[56%] h-[95%] max-h-64 -translate-x-1/2 object-contain'
        src={heroCardImage(hero)}
        alt=''
      />
    )}
  </div>
);
