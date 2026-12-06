import {
  ToggleGroup,
  ToggleGroupItem,
} from "@deadlock-mods/ui/components/toggle-group";
import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";
import {
  isReceptionMode,
  type ReceptionMode,
  selectMemberReception,
} from "@/lib/store/slices/sync-server";

const SEGMENTS: readonly ReceptionMode[] = ["auto", "ask", "ignore"];

type MemberReceptionSelectProps = {
  squadId: string;
  steamId: string;
  memberName: string;
};

export const MemberReceptionSelect = ({
  squadId,
  steamId,
  memberName,
}: MemberReceptionSelectProps) => {
  const { t } = useTranslation();
  const mode = usePersistedStore((state) =>
    selectMemberReception(state, squadId, steamId),
  );
  const setMemberReception = usePersistedStore(
    (state) => state.setMemberReception,
  );

  return (
    <ToggleGroup
      aria-label={t("squads.redesign.b.row.receptionLabel", {
        name: memberName,
      })}
      className='shrink-0 gap-0.5 rounded-lg bg-secondary/60 p-[3px]'
      onValueChange={(value) => {
        if (isReceptionMode(value)) setMemberReception(squadId, steamId, value);
      }}
      type='single'
      value={mode}>
      {SEGMENTS.map((option) => (
        <ToggleGroupItem
          className='h-auto min-w-0 rounded-md px-2.5 py-1 font-medium text-foreground/80 text-xs leading-[15px] hover:bg-foreground/5 hover:text-foreground data-[state=on]:bg-primary data-[state=on]:font-bold data-[state=on]:text-primary-foreground'
          key={option}
          title={t(`squads.member.receptionModes.${option}`)}
          value={option}>
          {t(`squads.redesign.b.modes.${option}`)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
};
