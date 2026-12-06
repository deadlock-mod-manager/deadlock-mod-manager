import { PlusIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";

/** Points to the heroes below, where a click adds a main. */
export const MainHeroesAddCard = ({ onAdd }: { onAdd: () => void }) => {
  const { t } = useTranslation();

  return (
    <li>
      <button
        className='flex h-[280px] w-[200px] flex-col items-center justify-center gap-2.5 rounded-[14px] border border-white/20 px-4 text-center transition-colors hover:border-white/40 hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
        onClick={onAdd}
        type='button'>
        <span className='flex size-11 items-center justify-center rounded-full bg-white/[0.06]'>
          <PlusIcon aria-hidden className='size-[18px]' weight='bold' />
        </span>
        <span className='font-semibold text-[13px] text-foreground'>
          {t("squads.redesign.heroes.mains.add.title")}
        </span>
        <span className='text-[11px] text-muted-foreground'>
          {t("squads.redesign.heroes.mains.add.hint")}
        </span>
      </button>
    </li>
  );
};
