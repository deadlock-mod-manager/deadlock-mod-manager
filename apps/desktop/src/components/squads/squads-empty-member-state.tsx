import { useTranslation } from "react-i18next";

type EmptyReason = "notSharing" | "noLoadout" | "noSkinsForMains";

/** Why a friend's row has no skin to show. */
export const SquadsEmptyMemberState = ({ reason }: { reason: EmptyReason }) => {
  const { t } = useTranslation();

  return (
    <span className='text-muted-foreground text-xs'>
      {t(`squads.redesign.f.memberEmpty.${reason}`)}
    </span>
  );
};
