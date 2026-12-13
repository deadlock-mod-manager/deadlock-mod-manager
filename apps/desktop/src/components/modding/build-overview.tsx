import {
  ArrowRightIcon,
  GameControllerIcon,
  HouseIcon,
  PlayCircleIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

const steps = [
  { icon: PlayCircleIcon, title: "modding.launch", hint: "modding.launchHint" },
  {
    icon: GameControllerIcon,
    title: "modding.customMatch",
    hint: "modding.matchHint",
  },
  { icon: HouseIcon, title: "modding.hideout", hint: "modding.hideoutHint" },
];

export const BuildOverview = ({ live }: { live: boolean }) => {
  const { t } = useTranslation();
  const visibleSteps = live ? steps.slice(1) : steps;

  return (
    <section className='space-y-3 lg:space-y-4'>
      <h2 className='font-["Forevs_Demo"] font-bold text-xl'>
        {t("modding.preview")}
      </h2>
      <ol className={cn("grid gap-y-5", !live && "modding-steps-horizontal")}>
        {visibleSteps.map(({ icon: Icon, title, hint }, index) => (
          <li key={title} className='relative flex items-start gap-3'>
            <Icon
              className='size-8 shrink-0 text-primary'
              weight='duotone'
              aria-hidden
            />
            <div className='space-y-1'>
              <h3 className='font-semibold'>{t(title)}</h3>
              <p className='text-[13px] leading-5 text-muted-foreground text-pretty'>
                {t(hint)}
              </p>
            </div>
            {index < visibleSteps.length - 1 && (
              <ArrowRightIcon
                className='modding-arrow absolute top-2 -right-7 size-4 text-muted-foreground'
                aria-hidden
              />
            )}
          </li>
        ))}
      </ol>
    </section>
  );
};
