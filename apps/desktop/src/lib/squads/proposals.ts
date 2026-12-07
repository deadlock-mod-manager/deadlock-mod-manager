import { toast } from "@deadlock-mods/ui/components/sonner";
import type { ReactElement } from "react";
import { create } from "zustand";
import { usePersistedStore } from "@/lib/store";
import type { ProfileId } from "@/types/profiles";
import type { ProvenanceRecord } from "./provenance";
import { requestReception } from "./reception";
import { dismissedKey, friendSkinId } from "./reconcile";

const PROPOSAL_TOAST_MS = 20_000;
/** Clear of the page bar, where the Squads page keeps its controls. */
export const SQUAD_TOAST_POSITION = "bottom-right";

export type FriendSkin = {
  profileId: ProfileId;
  memberId: string;
  heroKey: string;
  remoteId: string;
};

const idOf = (skin: FriendSkin) =>
  friendSkinId(skin.profileId, skin.memberId, skin.heroKey, skin.remoteId);

/**
 * `offered` waits for an answer, `snoozed` was answered Not now, `accepted`
 * goes on like an auto member's skin, and `failed` cannot go on unattended
 * this session, so planning counts it as dismissed in every profile.
 */
type ProposalStatus = "offered" | "accepted" | "snoozed" | "failed";

export type SquadProposal = FriendSkin & {
  id: string;
  memberName: string;
  modName: string;
  /** Taking the user's own skin off is its own question: a change asks again. */
  replacesOwnSkin: boolean;
  status: ProposalStatus;
  /** Offered by the latest cycle; the others keep only their answer until a later cycle offers them again. */
  listed: boolean;
};

export type ProposalDraft = Omit<SquadProposal, "id" | "status" | "listed">;

/** What this app session knows about friends' skins offered to it; a restart asks again. */
export const useSquadProposals = create<{
  proposals: ReadonlyMap<string, SquadProposal>;
}>()(() => ({ proposals: new Map() }));

const update = (
  change: (proposals: Map<string, SquadProposal>) => void,
): void =>
  useSquadProposals.setState(({ proposals }) => {
    const next = new Map(proposals);
    change(next);
    return { proposals: next };
  });

const sameSlot = (a: FriendSkin, b: FriendSkin) =>
  a.profileId === b.profileId &&
  a.memberId === b.memberId &&
  a.heroKey === b.heroKey;

/**
 * Lists the latest cycle's offers. A friend's new pick for a hero replaces the
 * old one and its answer. Returns the offers to announce: new ones, and ones
 * whose question changed because the user's own skin is now on the hero.
 */
export const listProposals = (
  drafts: readonly ProposalDraft[],
): SquadProposal[] => {
  const announce: SquadProposal[] = [];
  update((proposals) => {
    for (const [id, proposal] of proposals) {
      if (proposal.listed) proposals.set(id, { ...proposal, listed: false });
    }
    for (const draft of drafts) {
      const id = idOf(draft);
      const known = proposals.get(id);
      for (const [otherId, other] of proposals) {
        if (
          otherId !== id &&
          other.status !== "failed" &&
          sameSlot(other, draft)
        ) {
          proposals.delete(otherId);
        }
      }
      const status =
        known === undefined || known.replacesOwnSkin !== draft.replacesOwnSkin
          ? undefined
          : known.status;
      const proposal: SquadProposal = {
        ...draft,
        id,
        status: status ?? "offered",
        listed: true,
      };
      // Re-added so the list keeps the cycle's order.
      proposals.delete(id);
      proposals.set(id, proposal);
      if (status === undefined) announce.push(proposal);
    }
  });
  return announce;
};

/** The cycle could not tell what friends offer, as when signed out: nothing is listed, answers stay. */
export const unlistProposals = (): void => {
  listProposals([]);
};

/** Answers per `friendSkinId` in the profile, with whether each covered taking the user's own skin off. */
export const acceptedProposals = (
  profileId: ProfileId,
): ReadonlyMap<string, boolean> =>
  new Map(
    [...useSquadProposals.getState().proposals.values()]
      .filter(
        (proposal) =>
          proposal.profileId === profileId && proposal.status === "accepted",
      )
      .map((proposal) => [proposal.id, proposal.replacesOwnSkin]),
  );

/** Remote ids of every accepted offer: the user touched them, so their downloads stay. */
export const acceptedRemoteIds = (): ReadonlySet<string> =>
  new Set(
    [...useSquadProposals.getState().proposals.values()]
      .filter((proposal) => proposal.status === "accepted" && proposal.listed)
      .map((proposal) => proposal.remoteId),
  );

/** `dismissedKey`s of the skins that failed this session, in any profile. */
export const failedSkinKeys = (): string[] =>
  [...useSquadProposals.getState().proposals.values()]
    .filter((proposal) => proposal.status === "failed")
    .map((proposal) =>
      dismissedKey(proposal.memberId, proposal.heroKey, proposal.remoteId),
    );

export const failProposal = (draft: ProposalDraft): void =>
  update((proposals) => {
    const id = idOf(draft);
    proposals.set(id, {
      ...draft,
      id,
      status: "failed",
      listed: proposals.get(id)?.listed ?? false,
    });
  });

/** Gives failed skins another try, as once a friend shares a new file selection or the user picks the files. */
export const clearFailures = (
  matches: (proposal: SquadProposal) => boolean,
): void => {
  const { proposals } = useSquadProposals.getState();
  const cleared = [...proposals.values()].filter(
    (proposal) => proposal.status === "failed" && matches(proposal),
  );
  if (cleared.length === 0) return;
  update((next) => {
    for (const proposal of cleared) next.delete(proposal.id);
  });
};

/** The skin was refused or taken off: offered again, it is a new question. A failure stands. */
export const settleProposal = (skin: FriendSkin): void => {
  const known = useSquadProposals.getState().proposals.get(idOf(skin));
  if (!known || known.status === "failed") return;
  update((proposals) => proposals.delete(known.id));
};

const settleWhere = (matches: (proposal: SquadProposal) => boolean) => {
  const settled = [...useSquadProposals.getState().proposals.values()].filter(
    (proposal) => proposal.status !== "failed" && matches(proposal),
  );
  for (const proposal of settled) settleProposal(proposal);
  return settled;
};

/** Answers about skins a friend still publishing no longer lists stop holding: listed again, they are asked again. */
export const settleWithdrawnProposals = (
  publishing: ReadonlySet<string>,
  offered: (skin: Omit<FriendSkin, "profileId">) => boolean,
): void => {
  settleWhere(
    (proposal) => publishing.has(proposal.memberId) && !offered(proposal),
  );
};

/** Questions about kept heroes close, and their answers stop holding, so allowing the hero again asks again. */
export const settleKeptHeroProposals = (kept: ReadonlySet<string>): void => {
  for (const proposal of settleWhere((entry) => kept.has(entry.heroKey))) {
    toast.dismiss(proposal.id);
  }
};

/** The user turned the friend's skin down or took it off: it stays off until the friend shares another one. */
export const dismissFriendSkin = (skin: FriendSkin): void => {
  usePersistedStore
    .getState()
    .dismissFriendSkin(
      dismissedKey(skin.memberId, skin.heroKey, skin.remoteId),
    );
  toast.dismiss(idOf(skin));
  settleProposal(skin);
};

/** Forgets a friend's skin without touching files: the user put their own look on the hero since. */
export const releaseFriendSkin = (record: ProvenanceRecord): void => {
  usePersistedStore.getState().dropFriendSkinRecord(record);
  dismissFriendSkin({ ...record, remoteId: record.placedRemoteId });
};

const setStatus = (proposal: SquadProposal, status: ProposalStatus) =>
  update((proposals) => {
    proposals.set(proposal.id, {
      ...(proposals.get(proposal.id) ?? proposal),
      status,
    });
  });

/** The next cycle plans afresh and puts the skin on only if the offer still stands. */
export const acceptProposal = (proposal: SquadProposal): void => {
  toast.dismiss(proposal.id);
  if (
    usePersistedStore.getState().keepOwnSkinHeroes.includes(proposal.heroKey)
  ) {
    return;
  }
  usePersistedStore.getState().keepSquadDownload(proposal.remoteId);
  setStatus(proposal, "accepted");
  void requestReception("accept");
};

/** Not now: hidden for this app session, so the next launch asks again. */
export const snoozeProposal = (proposal: SquadProposal): void => {
  setStatus(proposal, "snoozed");
  toast.dismiss(proposal.id);
};

export const ignoreProposal = (proposal: SquadProposal): void =>
  dismissFriendSkin(proposal);

export const keepOwnSkin = (heroKey: string): void => {
  usePersistedStore.getState().setKeepOwnSkin(heroKey, true);
  settleKeptHeroProposals(new Set([heroKey]));
  // The store change made while a cycle runs schedules nothing.
  void requestReception("change");
};

type ProposalToastRenderer = (proposal: SquadProposal) => ReactElement;

let renderProposalToast: ProposalToastRenderer | null = null;

/** Registered by the renderer, which owns the offer's layout; without it no offer toast shows. */
export const setProposalToastRenderer = (
  render: ProposalToastRenderer | null,
): void => {
  renderProposalToast = render;
};

export const showProposalToast = (proposal: SquadProposal): void => {
  const render = renderProposalToast;
  if (!render) return;
  toast.custom(() => render(proposal), {
    id: proposal.id,
    position: SQUAD_TOAST_POSITION,
    duration: PROPOSAL_TOAST_MS,
    style: { height: "auto" },
  });
};
