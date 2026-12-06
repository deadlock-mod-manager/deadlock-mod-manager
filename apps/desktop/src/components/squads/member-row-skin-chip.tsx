import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import type { SkinState } from "./member-row-types";

const CHIP_CLASS = {
  onHero: "bg-signal-good/[0.08] text-signal-good",
  waiting: "bg-primary/10 text-primary",
  goingOn: "border border-foreground/20 text-foreground/80",
  needsFiles: "bg-primary/10 text-primary",
} satisfies Record<SkinState, string>;

export const MemberRowSkinChip = ({ state }: { state: SkinState }) => {
  const { t } = useTranslation();

  return (
    <span
      className={cn(
        "shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 font-bold text-[11px] leading-[14px]",
        CHIP_CLASS[state],
      )}>
      {t(`squads.redesign.b.skinState.${state}`)}
    </span>
  );
};
