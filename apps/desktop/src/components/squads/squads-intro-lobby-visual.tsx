import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { SquadsIntroPortrait } from "./squads-intro-portrait";

const SLOTS = [
  { hero: "Haze", label: "squads.redesign.a.intro.steps.lobbyFriendTwo" },
  { hero: "Infernus", label: "squads.redesign.a.intro.steps.lobbyFriendOne" },
  { hero: "Lady Geist", label: "squads.redesign.a.intro.steps.lobbyYou" },
  { hero: "Abrams", label: "squads.redesign.a.intro.steps.lobbyOthers" },
  { hero: "Vindicta", label: null },
] as const;

export const SquadsIntroLobbyVisual = () => {
  const { t } = useTranslation();

  return (
    <div className='flex items-end gap-2'>
      {SLOTS.map(({ hero, label }, index) => {
        const squad = index < 3;
        return (
          <div className='flex flex-col items-center gap-1.5' key={hero}>
            <SquadsIntroPortrait
              className={cn("h-[72px] w-[52px]", !squad && "opacity-45")}
              hero={hero}
              highlighted={squad}
            />
            <span
              className={cn(
                "font-semibold text-[11px] leading-[13px]",
                squad ? "text-primary" : "text-muted-foreground",
              )}>
              {label ? t(label) : "\u00a0"}
            </span>
          </div>
        );
      })}
    </div>
  );
};
