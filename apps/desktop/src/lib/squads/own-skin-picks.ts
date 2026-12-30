import { toast } from "@deadlock-mods/ui/components/sonner";
import type {
  SwapAnalytics,
  SwapProfile,
  useUnattendedModSwap,
} from "@/hooks/use-unattended-mod-swap";
import i18n from "@/lib/i18n";
import { createLogger } from "@/lib/logger";
import { applyHeroSelection } from "@/lib/mods/hero-selection";
import { dependentsOf } from "@/lib/mods/silent-file-tree";
import { usePersistedStore } from "@/lib/store";
import type { OwnSkinPick } from "@/lib/store/slices/next-match-skins";
import { isGameRunning } from "@/lib/tauri-commands";
import type { LocalMod } from "@/types/mods";
import type { ProfileId } from "@/types/profiles";
import { warnAboutOwnSkin } from "./own-skin-warning";
import { type SquadSkinResolver, squadSkinResolver } from "./squad-skin-tree";
import {
  dismissFriendSkin,
  releaseFriendSkin,
  useSquadProposals,
} from "./proposals";
import { changingFiles } from "./reception";
import { activeSkinsByHero } from "./reception-input";
import type { Offer } from "./reconcile.types";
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
 * skin waiting for the game to close has no record or offer yet, so only the
 * offers themselves can be dismissed.
 */
let heldPicks: OwnSkinPick[] = [];

/**
 * Dismisses what each member offers for a hero the user dressed at close, so
 * no friend's skin takes it back and nobody asks again. A friend's skin the
 * user picked stays offered.
 */
export const releaseHeldOffers = (offers: readonly Offer[]) => {
  for (const { profileId, heroKey, remoteId } of heldPicks) {
    for (const offer of offers) {
      if (offer.heroKey !== heroKey || offer.mod.remoteId === remoteId) {
        continue;
      }
      dismissFriendSkin({
        profileId,
        memberId: offer.member.memberId,
        heroKey,
        remoteId: offer.mod.remoteId,
      });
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
  for (const record of usePersistedStore.getState().friendSkinRecords) {
    if (
      record.profileId === profileId &&
      record.heroKey === heroKey &&
      record.placedRemoteId !== picked
    ) {
      releaseFriendSkin(record);
    }
  }
  for (const proposal of useSquadProposals.getState().proposals.values()) {
    if (
      proposal.listed &&
      proposal.status !== "failed" &&
      proposal.profileId === profileId &&
      proposal.heroKey === heroKey
    ) {
      dismissFriendSkin(proposal);
    }
  }
};

/** Puts back the skins a failed pick took off, as they were. */
const putBack = async (
  removed: readonly LocalMod[],
  swap: Swap,
  profile: SwapProfile,
  resolver: SquadSkinResolver,
  onProfile: () => boolean,
) => {
  for (const { remoteId } of removed) {
    const mod = findMod(remoteId);
    const tree = mod && (await resolver.resolveSquadSkinTree(mod));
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
  signal?: AbortSignal,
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
  const resolver = squadSkinResolver(profile.folder);
  const snapshot = await resolver.snapshot();
  // Without it a pick whose download was cleaned up would read as needing the
  // user and be dropped; the picks wait for the next cycle instead.
  if (!snapshot && picks.some((pick) => pick.remoteId !== null)) {
    logger.info("Skins picked in game wait: the profile could not be read");
    return;
  }

  for (const pick of picks) {
    if (signal?.aborted || !onProfile()) return;
    const { heroKey, remoteId } = pick;
    const target = remoteId === null ? null : findMod(remoteId);
    // Such a mod never goes on unattended.
    if (target === undefined || target?.usesCriticalPaths) {
      drop(pick);
      continue;
    }
    const tree = target && (await resolver.resolveSquadSkinTree(target));
    const { localMods, ownSkinPicks } = usePersistedStore.getState();
    if (signal?.aborted || !onProfile()) return;
    if (!ownSkinPicks.includes(pick)) continue;
    const active = (activeSkinsByHero(localMods).get(heroKey) ?? []).flatMap(
      (id) => findMod(id) ?? [],
    );
    const leaving = active.filter((mod) => mod.remoteId !== remoteId);
    if ((target && !tree) || dependentsOf(leaving, localMods).length > 0) {
      logger
        .withMetadata({ heroKey, remoteId })
        .warn("A skin picked in game cannot go on without asking");
      drop(pick);
      warnAboutOwnSkin(
        i18n.t("wardrobe.pickFailed", { hero: heroKey }),
        pickToastId(heroKey),
        target,
      );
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
        // An earlier pick for the hero can still say it couldn't go on.
        toast.dismiss(pickToastId(heroKey));
        if (result === "applied" && remoteId !== null) {
          usePersistedStore.getState().keepSquadDownload(remoteId);
        }
        // It replaces the skin Shuffle was keeping for the hero.
        usePersistedStore.getState().dropOwnSkins(profile.id, heroKey);
        releaseFriendSkins(profile.id, heroKey, remoteId);
        heldPicks.push(pick);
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
      await putBack(removed, swap, profile, resolver, onProfile);
      logger
        .withMetadata({ heroKey, remoteId })
        .warn("Could not put on a skin picked in game");
      warnAboutOwnSkin(
        i18n.t("wardrobe.pickFailed", { hero: heroKey }),
        pickToastId(heroKey),
        target,
      );
    });
    if (stopped) return;
  }
};
