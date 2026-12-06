import type { SquadMember } from "@deadlock-mods/shared";
import { useTranslation } from "react-i18next";
import { loadoutSkins } from "@/lib/squads/loadout-skins";
import { memberLabel } from "@/lib/squads/member-label";
import { memberSkinsView } from "@/lib/squads/member-skins-view";
import { useModNames } from "@/lib/squads/use-mod-names";
import { usePersistedStore } from "@/lib/store";
import { MemberRowSelfAvatar } from "./member-row-self-avatar";
import { MemberRowPill } from "./member-row-pill";

/** The user's own row on a squad they share in: what that squad gets from them. */
export const MemberRowSelf = ({ member }: { member: SquadMember }) => {
  const { t } = useTranslation();
  const shareSkins = usePersistedStore((state) => state.shareSkins);
  const view = memberSkinsView({
    isSelf: true,
    shareSkins,
    sharesSkins: member.sharesSkins,
    hasLoadout: member.loadout !== null,
  });
  const skinIds = loadoutSkins(member.loadout?.loadout).map(
    ({ mod }) => mod.remoteId,
  );
  const modName = useModNames(skinIds);
  const names = skinIds.map(
    (remoteId) => modName(remoteId) ?? t("squads.member.unknownSkin"),
  );
  const summary =
    view === "ownSharingOff"
      ? t("squads.member.ownSharingOff")
      : view === "notSharing"
        ? t("squads.redesign.b.row.selfNotSharingHere")
        : names.length === 0
          ? t("squads.redesign.b.row.selfNoSkins")
          : t("squads.redesign.b.row.selfSharing", {
              skins: names.join(", "),
            });

  return (
    <li className='flex items-center gap-3.5 px-4 py-3'>
      <MemberRowSelfAvatar
        name={memberLabel(member)}
        steamId={member.steamId}
      />
      <div className='flex min-w-0 flex-1 flex-col gap-1'>
        <div className='flex min-w-0 items-center gap-1.5'>
          <span
            className='truncate font-semibold text-sm'
            title={member.steamId}>
            {memberLabel(member)}
          </span>
          <MemberRowPill>{t("squads.member.you")}</MemberRowPill>
        </div>
        <p className='min-w-0 truncate text-muted-foreground text-xs'>
          {summary}
        </p>
      </div>
    </li>
  );
};
