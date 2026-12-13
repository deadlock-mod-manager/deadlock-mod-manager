import { CheckCircleIcon, WarningIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useSkinBench } from "@/lib/squads/skin-bench";

export const BuildHistory = () => {
  const { t } = useTranslation();
  const history = useSkinBench((s) => s.history);
  if (!history.length) return null;
  return (
    <section className='min-w-0'>
      <h2 className='mb-2 font-["Forevs_Demo"] font-bold text-xl'>
        {t("modding.history")}
      </h2>
      <ul className='divide-y divide-border/70 text-[13px]'>
        {history.map((build) => (
          <li className='flex items-center gap-2 py-2' key={build.time}>
            {build.error ? (
              <WarningIcon
                aria-hidden
                className='size-4 text-amber-500'
                weight='duotone'
              />
            ) : (
              <CheckCircleIcon
                aria-hidden
                className='size-4 text-green-700 dark:text-green-400'
              />
            )}
            <span
              className={
                build.error ? "text-foreground" : "text-muted-foreground"
              }>
              {t(build.error ? "modding.rejected" : "modding.copied", {
                revision: build.revision,
              })}
            </span>
            <time
              className='ml-auto shrink-0 text-muted-foreground text-xs tabular-nums'
              dateTime={new Date(build.time).toISOString()}>
              {new Date(build.time).toLocaleTimeString()}
            </time>
          </li>
        ))}
      </ul>
    </section>
  );
};
