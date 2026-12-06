import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";
import { selectMemberReception } from "@/lib/store/slices/squads";
import { ReceptionModeToggle } from "./reception-mode-toggle";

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
    <ReceptionModeToggle
      aria-label={t("squads.home.row.receptionLabel", {
        name: memberName,
      })}
      look='row'
      onChange={(next) => setMemberReception(squadId, steamId, next)}
      value={mode}
      withTitles
    />
  );
};
