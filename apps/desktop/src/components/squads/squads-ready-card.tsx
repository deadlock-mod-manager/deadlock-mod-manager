import { useTranslation } from "react-i18next";
import { SquadsCard } from "./squads-card";
import { SquadsReadyCardCheck } from "./squads-ready-card-check";
import { useReadyChecks } from "./squads-ready-card-checks";

export const SquadsReadyCard = () => {
  const { t } = useTranslation();
  const checks = useReadyChecks();

  return (
    <SquadsCard border='foreground' padding='compact' stacked>
      <h2 className='font-bold text-[11px] text-muted-foreground uppercase leading-[14px] tracking-[1px]'>
        {t("squads.home.ready.title")}
      </h2>
      <ul className='flex flex-col gap-3'>
        {checks.map((check) => (
          <SquadsReadyCardCheck check={check} key={check.id} />
        ))}
      </ul>
    </SquadsCard>
  );
};
