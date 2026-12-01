import type { Squad } from "@deadlock-mods/shared";

export type SentPickUses = { remoteIds: readonly string[]; at: number };

type PickUsesReport = { squadId: string; enabledRemoteIds: string[] };

type PickUsesInput = {
  squads: readonly Squad[];
  selfSteamId: string;
  shareSkins: boolean;
  enabledRemoteIds: ReadonlySet<string>;
  sent: ReadonlyMap<string, SentPickUses>;
  /** When `squads` was fetched; a report sent later is not in it yet. */
  fetchedAt: number;
};

const sameIds = (a: readonly string[], b: readonly string[] | undefined) =>
  b !== undefined && a.join(",") === b.join(",");

/**
 * The squads whose server-side record of the picks the user has enabled is out of date.
 * Servers without `usedBy` are skipped, as are squads without picks, which hold no record.
 * A squad the user does not share skins in gets an empty list once, so members stop seeing them.
 */
export const pickUsesToSend = ({
  squads,
  selfSteamId,
  shareSkins,
  enabledRemoteIds,
  sent,
  fetchedAt,
}: PickUsesInput): PickUsesReport[] =>
  squads.flatMap((squad) => {
    const self = squad.members.find((member) => member.steamId === selfSteamId);
    const picks = squad.picks ?? [];
    if (
      !self ||
      picks.length === 0 ||
      picks.some((pick) => pick.usedBy === undefined)
    ) {
      return [];
    }
    const sharing = shareSkins && self.sharesSkins;
    const wanted = sharing
      ? picks
          .map((pick) => pick.remoteId)
          .filter((remoteId) => enabledRemoteIds.has(remoteId))
      : [];
    const last = sent.get(squad.id);
    const recorded =
      sharing && (last === undefined || last.at < fetchedAt)
        ? picks
            .filter((pick) => pick.usedBy?.includes(selfSteamId))
            .map((pick) => pick.remoteId)
        : last?.remoteIds;
    return sameIds(wanted, recorded)
      ? []
      : [{ squadId: squad.id, enabledRemoteIds: wanted }];
  });
