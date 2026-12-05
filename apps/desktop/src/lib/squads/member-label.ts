import type { SquadMember } from "@deadlock-mods/shared";
import i18n from "@/lib/i18n";

/** The name the member chose, else a stand-in built from the end of their Steam ID. */
export const memberLabel = ({
  steamId,
  displayName,
}: Pick<SquadMember, "steamId" | "displayName">): string =>
  displayName?.trim() ||
  i18n.t("squads.member.unnamed", { id: steamId.slice(-4) });
