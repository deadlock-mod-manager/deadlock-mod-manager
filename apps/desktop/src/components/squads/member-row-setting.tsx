import { Button } from "@deadlock-mods/ui/components/button";
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";
import {
  memberReceptionKey,
  selectMemberReception,
} from "@/lib/store/slices/squads";
import { squadButtonVariants } from "./squad-button-variants";

const NO_CHOICES: Record<string, never> = {};

type MemberRowSettingProps = {
  squadId: string;
  steamId: string;
  memberName: string;
};

/** The user's choice for one friend, and the way back to their default. */
export const MemberRowSetting = ({
  squadId,
  steamId,
  memberName,
}: MemberRowSettingProps) => {
  const { t } = useTranslation();
  const key = memberReceptionKey(squadId, steamId);
  const mode = usePersistedStore((state) =>
    selectMemberReception(state, squadId, steamId),
  );
  const chosen = usePersistedStore((state) => key in state.memberReception);
  const fallback = usePersistedStore((state) =>
    selectMemberReception(
      {
        memberReception: NO_CHOICES,
        receptionDefault: state.receptionDefault,
        askOnlySquads: state.askOnlySquads,
      },
      squadId,
      steamId,
    ),
  );
  const clearMemberReception = usePersistedStore(
    (state) => state.clearMemberReception,
  );
  const modeName = (value: string) => t(`squads.reception.modes.${value}`);

  return (
    <div className='flex min-w-0 flex-col gap-1.5'>
      <p className='font-bold text-[10px] text-muted-foreground uppercase leading-[13px] tracking-wide'>
        {t("squads.home.row.settingFor", { name: memberName })}
      </p>
      <div className='flex flex-wrap items-center gap-2.5'>
        <p className='text-foreground/80 text-xs'>
          {chosen
            ? t("squads.home.row.settingChosen", {
                mode: modeName(mode),
                fallback: modeName(fallback),
              })
            : t("squads.home.row.settingDefault", {
                mode: modeName(mode),
              })}
        </p>
        {chosen && (
          <Button
            className={squadButtonVariants({
              size: "line",
              variant: "primary",
            })}
            icon={<ArrowCounterClockwiseIcon />}
            onClick={() => clearMemberReception(squadId, steamId)}
            variant='outline'>
            {t("squads.home.row.useDefault")}
          </Button>
        )}
      </div>
    </div>
  );
};
