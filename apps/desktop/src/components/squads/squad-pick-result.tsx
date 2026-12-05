import type { ModDto } from "@deadlock-mods/shared";
import { SquadPickModLabel } from "./squad-pick-mod-label";
import { SquadPickThumb } from "./squad-pick-thumb";

export const SquadPickResult = ({ mod }: { mod: ModDto }) => (
  <div className='flex min-w-0 items-center gap-3'>
    <SquadPickThumb className='h-9 w-16' mod={mod} />
    <div className='min-w-0 space-y-1'>
      <p className='truncate font-medium text-sm'>{mod.name}</p>
      <SquadPickModLabel mod={mod} />
    </div>
  </div>
);
