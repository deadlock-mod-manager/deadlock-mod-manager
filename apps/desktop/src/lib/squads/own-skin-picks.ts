import { toast } from "@deadlock-mods/ui/components/sonner";
import {
  dependentsOf,
  type SwapAnalytics,
  type SwapProfile,
  silentFileTreeOrDisabled,
  type useUnattendedModSwap,
} from "@/hooks/use-unattended-mod-swap";
import i18n from "@/lib/i18n";
import { createLogger } from "@/lib/logger";
import { applyHeroSelection } from "@/lib/mods/hero-selection";
import { usePersistedStore } from "@/lib/store";
import type { OwnSkinPick } from "@/lib/store/slices/sync-server";
import { getProfileVpkSnapshot, isGameRunning } from "@/lib/tauri-commands";
import type { LocalMod } from "@/types/mods";
import type { ProfileId } from "@/types/profiles";
import {
  changingFiles,
  receptionSession,
  settleProposal,
  useSquadProposals,
} from "./reception";
import { activeSkinsByHero } from "./reception-input";
import { dismissedKey } from "./reconcile";
import type { SquadMemberState } from "./reconcile.types";
import { pickToastId } from "./wardrobe";

const logger = createLogger("own-skin-picks");

const ANALYTICS: SwapAnalytics = {
  analyticsEntryPoint: "other",
  analyticsOperationKind: "enable",
};

type Swap = Pick<
  ReturnType<typeof useUnattendedModSwap>,
  "installMod" | "uninstallMod"
>;

const drop = (pick: OwnSkinPick) =>
  usePersistedStore.getState().dropOwnSkinPicks([pick]);

const findMod = (remoteId: string) =>
  usePersistedStore
    .getState()
    .localMods.find((mod) => mod.remoteId === remoteId);

/**
 * Picks that went on at close, until the squads are known: an auto friend's
 * skin waiting for the game to close has no record or proposal yet, so only
 * the offers themselves can be dismissed.
 */
let heldPicks: Pick<OwnSkinPick, "heroKey" | "remoteId">[] = [];

/**
 * Dismisses what each member offers for a hero the user dressed at close, so
 * no friend's skin takes it back and nobody asks again. A friend's skin the
 * user picked stays offered.
 */
export const releaseHeldOffers = (members: readonly SquadMemberState[]) => {
  const state = usePersistedStore.getState();
  for (const { heroKey, remoteId } of heldPicks) {
    for (const member of members) {
      const offered =
        member.published?.loadout.heroes.find(
          (hero) => hero.heroKey === heroKey,
        )?.mods ?? [];
      for (const mod of offered) {
        if (mod.remoteId === remoteId) continue;
        state.dismissFriendSkin(
          dismissedKey(member.memberId, heroKey, mod.remoteId),
        );
      }
    }
  }
  heldPicks = [];
};

/**
 * The user chose their own look for the hero, so no friend's skin takes it
 * back. A friend's skin the user picked keeps its record, so it still comes
 * off when the friend withdraws it.
 */
const releaseFriendSkins = (
  profileId: ProfileId,
  heroKey: string,
  picked: string | null,
) => {
  const state = usePersistedStore.getState();
  for (const record of state.friendSkinRecords) {
    if (
      record.profileId !== profileId ||
      record.heroKey !== heroKey ||
      record.placedRemoteId === picked
    ) {
      continue;
    }
    state.dropFriendSkinRecord(record);
    state.dismissFriendSkin(
      dismissedKey(record.memberId, heroKey, record.placedRemoteId),
    );
    settleProposal({ ...record, remoteId: record.placedRemoteId });
  }
  for (const proposal of useSquadProposals.getState().proposals) {
    if (proposal.profileId !== profileId || proposal.heroKey !== heroKey) {
      continue;
    }
    state.dismissFriendSkin(
      dismissedKey(proposal.memberId, heroKey, proposal.remoteId),
    );
    settleProposal(proposal);
  }
};

const readSnapshot = (folder: string | null) =>
  getProfileVpkSnapshot(folder).catch((error) => {
    logger
      .withMetadata({ profileFolder: folder })
      .withError(error)
      .warn("Could not read the profile's files for skins picked in game");
    return undefined;
  });

/** Puts back the skins a failed pick took off, as they were. */
const putBack = async (
  removed: readonly LocalMod[],
  swap: Swap,
  profile: SwapProfile,
  onProfile: () => boolean,
) => {
  const snapshot = readSnapshot(profile.folder);
  for (const { remoteId } of removed) {
    const mod = findMod(remoteId);
    const tree =
      mod &&
      (await silentFileTreeOrDisabled(
        mod,
        await snapshot,
        undefined,
        receptionSession.chosen.get(remoteId),
      ));
    if (!mod || !tree || !onProfile()) continue;
    await swap.installMod(mod, tree, ANALYTICS, profile);
  }
};

/**
 * Once the game has closed, puts on the skins picked while it ran, as the
 * user would in My Mods: the pick goes on and the hero's other skins come
 * off; a null pick takes them all off. Another profile's picks are dropped.
 * Each pick is dropped once tried, so a failing one never lands days later,
 * unless the game or a profile change stopped it: it then stays for the next
 * match and the next close. `mayChangeFiles` says whether the active profile
 * may still change.
 */
export const applyOwnSkinPicks = async (
  swap: Swap,
  mayChangeFiles: () => boolean,
): Promise<void> => {
  const state = usePersistedStore.getState();
  if (state.ownSkinPicks.length === 0 || !mayChangeFiles()) return;
  const profile: SwapProfile = {
    id: state.activeProfileId,
    folder: state.getActiveProfile()?.folderName ?? null,
  };
  state.dropOwnSkinPicks(
    state.ownSkinPicks.filter((pick) => pick.profileId !== profile.id),
  );
  const picks = state.ownSkinPicks.filter(
    (pick) => pick.profileId === profile.id,
  );
  // An install goes into whichever profile is active.
  const onProfile = () =>
    mayChangeFiles() &&
    usePersistedStore.getState().activeProfileId === profile.id;
  const snapshot = await readSnapshot(profile.folder);
  // Without it a pick whose download was cleaned up would read as needing the
  // user and be dropped; the picks wait for the next cycle instead.
  if (!snapshot && picks.some((pick) => pick.remoteId !== null)) {
    logger.info("Skins picked in game wait: the profile could not be read");
    return;
  }

  for (const pick of picks) {
    if (!onProfile()) return;
    const { heroKey, remoteId } = pick;
    const target = remoteId === null ? null : findMod(remoteId);
    // Such a mod never goes on unattended.
    if (target === undefined || target?.usesCriticalPaths) {
      drop(pick);
      continue;
    }
    const tree =
      target &&
      (await silentFileTreeOrDisabled(
        target,
        snapshot,
        undefined,
        receptionSession.chosen.get(target.remoteId),
      ));
    const { localMods } = usePersistedStore.getState();
    const active = (activeSkinsByHero(localMods).get(heroKey) ?? []).flatMap(
      (id) => findMod(id) ?? [],
    );
    const leaving = active.filter((mod) => mod.remoteId !== remoteId);
    if ((target && !tree) || dependentsOf(leaving, localMods).length > 0) {
      logger
        .withMetadata({ heroKey, remoteId })
        .warn("A skin picked in game cannot go on without asking");
      drop(pick);
      toast.warning(i18n.t("wardrobe.pickFailed", { hero: heroKey }), {
        id: pickToastId(heroKey),
      });
      continue;
    }
    let stopped = false;
    await changingFiles(async () => {
      const removed: LocalMod[] = [];
      const result = await applyHeroSelection(active, target ? [target] : [], {
        uninstall: async (mod) => {
          const done = onProfile() && (await swap.uninstallMod(mod, profile));
          if (done) removed.push(mod);
          return done;
        },
        install: async (mod) =>
          onProfile() &&
          !!tree &&
          swap.installMod(mod, tree, ANALYTICS, profile),
      });
      if (result !== "aborted") {
        drop(pick);
        if (result === "applied" && remoteId !== null) {
          usePersistedStore.getState().keepSquadDownload(remoteId);
        }
        releaseFriendSkins(profile.id, heroKey, remoteId);
        heldPicks.push({ heroKey, remoteId });
        return;
      }
      stopped = !onProfile() || (await isGameRunning().catch(() => true));
      if (stopped) {
        logger
          .withMetadata({ heroKey, remoteId })
          .info("A skin picked in game waits for the game to close again");
        return;
      }
      drop(pick);
      await putBack(removed, swap, profile, onProfile);
      logger
        .withMetadata({ heroKey, remoteId })
        .warn("Could not put on a skin picked in game");
      toast.warning(i18n.t("wardrobe.pickFailed", { hero: heroKey }), {
        id: pickToastId(heroKey),
      });
    });
    if (stopped) return;
  }
};
