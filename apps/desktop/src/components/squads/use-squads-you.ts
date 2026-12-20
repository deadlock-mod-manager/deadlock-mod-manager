import type { Squad } from "@deadlock-mods/shared";
import { useTranslation } from "react-i18next";
import { loadoutSkins } from "@/lib/squads/loadout-skins";
import { memberLabel } from "@/lib/squads/member-label";
import { memberSkinsView } from "@/lib/squads/member-skins-view";
import { useModNames } from "@/lib/squads/use-mod-names";
import { usePersistedStore } from "@/lib/store";
import { useSquadsSession } from "./squads-session-context";

/** What a squad gets from the user, for the You card: their name, what they share, and the line that says so. */
export const useSquadsYou = (
  squad: Squad,
  { compact }: { compact: boolean },
) => {
  const { t } = useTranslation();
  const { steamId } = useSquadsSession();
  const shareSkins = usePersistedStore((state) => state.shareSkins);
  const displayName = usePersistedStore((state) => state.syncDisplayName);
  const self = squad.members.find((member) => member.steamId === steamId);
  const skins = loadoutSkins(self?.loadout?.loadout);
  const modName = useModNames(skins.map(({ mod }) => mod.remoteId));
  const skinName = (remoteId: string) =>
    modName(remoteId) ?? t("squads.member.unknownSkin");
  const view = memberSkinsView({
    isSelf: true,
    shareSkins,
    sharesSkins: self?.sharesSkins !== false,
    hasLoadout: self?.loadout != null,
  });
  const shared = view === "ownSharingOff" || view === "notSharing" ? [] : skins;

  const status =
    view === "ownSharingOff"
      ? t("squads.member.ownSharingOff")
      : view === "notSharing"
        ? t("squads.home.you.notSharingHere")
        : t(
            compact ? "squads.home.you.sharingHere" : "squads.home.you.sharing",
            { count: shared.length },
          );

  return {
    name: displayName ?? (self ? memberLabel(self) : ""),
    status,
    shared,
    skinName,
  };
};
