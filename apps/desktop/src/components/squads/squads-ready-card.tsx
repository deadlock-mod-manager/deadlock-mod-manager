import type { Squad } from "@deadlock-mods/shared";
import { useTranslation } from "react-i18next";
import { SquadsReadyCardCheck } from "./squads-ready-card-check";
import { useReadyChecks } from "./squads-ready-card-checks";

type SquadsReadyCardProps = {
  squads: readonly Squad[];
  steamId: string;
};

export const SquadsReadyCard = ({ squads, steamId }: SquadsReadyCardProps) => {
  const { t } = useTranslation();
  const checks = useReadyChecks(squads, steamId);

  return (
    <section className='flex flex-col gap-3 rounded-xl border border-foreground/5 bg-card p-[15px]'>
      <h2 className='font-bold text-[11px] text-muted-foreground uppercase leading-[14px] tracking-[1px]'>
        {t("squads.redesign.b.ready.title")}
      </h2>
      <ul className='flex flex-col gap-3'>
        {checks.map((check) => (
          <SquadsReadyCardCheck check={check} key={check.id} />
        ))}
      </ul>
    </section>
  );
};
