import { CheckCircleIcon, InfoIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { useReadyChecks } from "./squads-ready-card-checks";

/** One line for the compact You card: ready, or the first thing still in the way. Changing skins between matches is optional, so it never is. */
export const SquadsReadyCardSummary = () => {
  const { t } = useTranslation();
  const blocking = useReadyChecks().find(
    (check) => check.tone !== "ok" && check.id !== "betweenMatches",
  );
  const Icon = blocking ? InfoIcon : CheckCircleIcon;

  return (
    <p
      className={cn(
        "flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs",
        blocking
          ? "bg-foreground/5 text-foreground/80"
          : "bg-[#7DD3A010] text-[#BFE8CF] [&>svg]:text-[#7DD3A0]",
      )}
      title={blocking?.detail}>
      <Icon aria-hidden className='size-3.5 shrink-0' />
      {blocking ? blocking.title : t("squads.home.ready.allReady")}
    </p>
  );
};
