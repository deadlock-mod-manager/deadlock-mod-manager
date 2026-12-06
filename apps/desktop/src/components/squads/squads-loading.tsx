import { Skeleton } from "@deadlock-mods/ui/components/skeleton";
import { useTranslation } from "react-i18next";
import { SQUADS_CARD_CLASS } from "./squads-card-class";

const ROWS = 3;

export const SquadsLoading = () => {
  const { t } = useTranslation();

  return (
    <div aria-busy className={SQUADS_CARD_CLASS} role='status'>
      <span className='sr-only'>{t("squads.redesign.f.loading")}</span>
      {Array.from({ length: ROWS }, (_, row) => (
        <div aria-hidden className='flex items-center gap-3' key={row}>
          <Skeleton className='size-9 shrink-0 rounded-full bg-white/5' />
          <div className='flex flex-1 flex-col gap-1.5'>
            <Skeleton className='h-2.5 w-[120px] rounded-full bg-white/[0.07]' />
            <Skeleton className='h-2 w-[180px] rounded-full bg-white/[0.04]' />
          </div>
          <Skeleton className='h-7 w-[120px] shrink-0 rounded-lg bg-white/[0.04]' />
        </div>
      ))}
    </div>
  );
};
