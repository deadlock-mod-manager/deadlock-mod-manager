import { CheckIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

const STEPS = ["connect", "squad", "invite"] as const;

type SquadsStep = (typeof STEPS)[number];

type SquadsStepsProps = {
  current: SquadsStep;
  /** The action for the current step. */
  children: ReactNode;
};

export const SquadsSteps = ({ current, children }: SquadsStepsProps) => {
  const { t } = useTranslation();
  const currentIndex = STEPS.indexOf(current);

  return (
    <section className='rounded-lg border border-border/50 bg-card/50 p-5'>
      <h2 className='font-semibold text-lg'>{t("squads.steps.title")}</h2>
      <ol className='mt-4 grid gap-4 lg:grid-cols-3'>
        {STEPS.map((step, index) => {
          const done = index < currentIndex;
          const active = index === currentIndex;
          return (
            <li
              aria-current={active ? "step" : undefined}
              className='flex gap-3'
              key={step}>
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full border font-semibold text-sm",
                  active && "border-primary bg-primary text-primary-foreground",
                  done && "border-primary/50 text-primary",
                  !active && !done && "text-muted-foreground",
                )}>
                {done ? (
                  <CheckIcon aria-hidden='true' weight='bold' />
                ) : (
                  index + 1
                )}
              </span>
              {done && (
                <span className='sr-only'>{t("squads.steps.done")}</span>
              )}
              <div className='min-w-0 space-y-0.5'>
                <p
                  className={cn(
                    "font-semibold text-sm",
                    !active && "text-muted-foreground",
                  )}>
                  {t(`squads.steps.${step}.title`)}
                </p>
                <p className='text-muted-foreground text-sm'>
                  {t(`squads.steps.${step}.description`)}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
      <div className='mt-5 border-border/30 border-t pt-5'>{children}</div>
    </section>
  );
};
