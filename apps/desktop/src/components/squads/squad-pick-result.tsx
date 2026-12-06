import type { ModDto } from "@deadlock-mods/shared";
import { cn } from "@/lib/utils";
import { SquadPickModLabel } from "./squad-pick-mod-label";
import { SquadPickThumb } from "./squad-pick-thumb";

type SquadPickResultProps = {
  mod: ModDto;
  dimmed: boolean;
};

export const SquadPickResult = ({ mod, dimmed }: SquadPickResultProps) => (
  <div className='flex min-w-0 items-center gap-2.5'>
    <SquadPickThumb
      className={cn("h-[34px] w-14 rounded-[5px]", dimmed && "opacity-50")}
      mod={mod}
    />
    <div className='flex min-w-0 flex-col gap-px'>
      <p
        className={cn(
          "truncate font-semibold text-[13px] leading-[1.33]",
          dimmed && "text-muted-foreground",
        )}>
        {mod.name}
      </p>
      <SquadPickModLabel mod={mod} />
    </div>
  </div>
);
