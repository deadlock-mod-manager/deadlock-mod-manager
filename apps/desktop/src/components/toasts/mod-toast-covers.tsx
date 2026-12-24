import type { ModDto } from "@deadlock-mods/shared";
import { ModToastCover } from "@/components/toasts/mod-toast-cover";
import {
  ToastOutcomeBadge,
  type ToastOutcome,
} from "@/components/toasts/toast-outcome-badge";

const VISIBLE_COVERS = 3;
const STEP_PX = 5;

interface ModToastCoversProps {
  mods: ModDto[];
  /** Index of the mod being worked on. It sits in front and moves back when done. */
  current?: number;
  /** How much of each mod is on, 0 to 1. */
  on: (index: number) => number;
  outcome?: ToastOutcome;
}

export const ModToastCovers = ({
  mods,
  current = 0,
  on,
  outcome,
}: ModToastCoversProps) => (
  <span aria-hidden className='relative block size-10' data-toast-cover=''>
    {mods.map((mod, index) => {
      const depth = (index - current + mods.length) % mods.length;
      const shift = Math.min(depth, VISIBLE_COVERS - 1) * STEP_PX;
      return (
        <ModToastCover
          className='!absolute top-0 left-0 !size-[30px] ring-2 ring-[--toast-bg] transition-[transform,opacity] duration-300 motion-reduce:transition-none'
          key={mod.remoteId}
          mod={mod}
          on={on(index)}
          style={{
            opacity: depth < VISIBLE_COVERS ? 1 : 0,
            transform: `translate(${shift}px, ${shift}px)`,
            zIndex: mods.length - depth,
          }}
        />
      );
    })}
    {outcome && (
      <span className='absolute inset-0 z-50'>
        <ToastOutcomeBadge outcome={outcome} />
      </span>
    )}
  </span>
);
