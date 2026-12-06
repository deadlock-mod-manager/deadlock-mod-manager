import type { SquadMember } from "@deadlock-mods/shared";
import { UsersIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { memberLabel } from "@/lib/squads/member-label";

type SquadPickUsersProps = {
  usedBy: readonly string[];
  members: readonly SquadMember[];
  steamId: string;
};

/** The members using a pick, the user first as "you". */
export const SquadPickUsers = ({
  usedBy,
  members,
  steamId,
}: SquadPickUsersProps) => {
  const { t } = useTranslation();
  const names = [...usedBy]
    .sort((a, b) => Number(b === steamId) - Number(a === steamId))
    .map((id) =>
      id === steamId
        ? t("squads.redesign.e.picks.you")
        : memberLabel(
            members.find((member) => member.steamId === id) ?? {
              steamId: id,
              displayName: null,
            },
          ),
    );

  return (
    <p className='flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground leading-[1.33]'>
      <UsersIcon className='size-3 shrink-0' />
      {names.length === 0
        ? t("squads.picks.usedByNobody")
        : t("squads.picks.usedBy", { names: names.join(", ") })}
    </p>
  );
};
