import type { LoadoutMod } from "@deadlock-mods/shared";
import type { ProfileId } from "@/types/profiles";
import { heroTier, TIER_RANK } from "./main-priorities";
import type { ProvenanceRecord } from "./provenance";
import type {
  InstallAction,
  ModVerdict,
  Offer,
  ReconcileAction,
  ReconciliationInput,
  ReconciliationPlan,
  SkipReason,
  SquadMemberState,
} from "./reconcile.types";

type ActionKind = Exclude<ReconcileAction["kind"], "defer">;

const PHASE = {
  release: 0,
  restore: 1,
  download: 2,
  install: 3,
  propose: 4,
  skip: 5,
} satisfies Record<ActionKind, number>;

const phaseOf = (action: ReconcileAction) =>
  PHASE[action.kind === "defer" ? action.action.kind : action.kind];

type PlanContext = ReconciliationInput & {
  filedUnderSeveralHeroes: ReadonlySet<string>;
};

/** Session identity of a friend's skin in one profile; also its offer toast's id. */
export const friendSkinId = (
  profileId: ProfileId,
  memberId: string,
  heroKey: string,
  remoteId: string,
): string => [profileId, memberId, heroKey, remoteId].join(":");

/** The persisted form: a dismissal holds in every profile. */
export const dismissedKey = (
  memberId: string,
  heroKey: string,
  remoteId: string,
) => [memberId, heroKey, remoteId].join(":");

export const parseDismissedKey = (key: string) => {
  const first = key.indexOf(":");
  const last = key.lastIndexOf(":");
  if (first === -1 || first === last) return null;
  return {
    memberId: key.slice(0, first),
    heroKey: key.slice(first + 1, last),
    remoteId: key.slice(last + 1),
  };
};

const idsFiledUnderSeveralHeroes = (
  offers: readonly Offer[],
): ReadonlySet<string> => {
  const heroOf = new Map<string, string>();
  const shared = new Set<string>();
  for (const { member, heroKey, mod } of offers) {
    if (member.mode === "ignore") continue;
    const seen = heroOf.get(mod.remoteId) ?? heroKey;
    heroOf.set(mod.remoteId, seen);
    if (seen !== heroKey) shared.add(mod.remoteId);
  }
  return shared;
};

const blockReason = (
  verdict: ModVerdict | undefined,
  skinForHero: boolean,
  allowNsfw: boolean,
): SkipReason | null => {
  if (!verdict?.inCatalog) return "not-in-catalog";
  if (!skinForHero) return "not_a_skin_for_hero";
  if (verdict.policyBlocked) return "policy-blocked";
  if (!allowNsfw && verdict.nsfw !== false) return "nsfw-blocked";
  return null;
};

type MemberSkins = {
  passing: LoadoutMod[];
  blocked: { mod: LoadoutMod; reason: SkipReason }[];
  /** Absent from an incomplete catalog: kept on if placed, never placed or skipped. */
  pending: LoadoutMod[];
};

/** The member's non-sound mods for the hero, split by the filters; the first passing one is their pick. */
const memberSkins = (
  member: SquadMemberState,
  heroKey: string,
  input: PlanContext,
  countOffline: boolean,
): MemberSkins => {
  const skins: MemberSkins = { passing: [], blocked: [], pending: [] };
  if (member.mode === "ignore" || input.keepOwnSkinHeroes.has(heroKey)) {
    return skins;
  }
  for (const offer of input.offers) {
    if (
      offer.member.memberId !== member.memberId ||
      offer.heroKey !== heroKey
    ) {
      continue;
    }
    const { mod } = offer;
    const verdict = input.verdicts.get(mod.remoteId);
    // Every catalog filter reads the missing listing, so a pending mod skips them all.
    const reason =
      (verdict?.pending
        ? null
        : blockReason(
            verdict,
            verdict?.skinForHero === true &&
              !input.filedUnderSeveralHeroes.has(mod.remoteId),
            input.allowNsfw,
          )) ??
      (input.dismissed.has(dismissedKey(member.memberId, heroKey, mod.remoteId))
        ? "dismissed"
        : null) ??
      (countOffline && !member.online ? "offline" : null);
    if (reason) skins.blocked.push({ mod, reason });
    else if (verdict?.pending) skins.pending.push(mod);
    else skins.passing.push(mod);
  }
  return skins;
};

const tierOf = (member: SquadMemberState | undefined, heroKey: string) =>
  member ? TIER_RANK[heroTier(member.priorities, heroKey)] : -1;

class PlanBuilder {
  readonly actions: ReconcileAction[] = [];
  private readonly downloads = new Set<string>();

  constructor(private readonly input: ReconciliationInput) {}

  skip(
    member: SquadMemberState,
    heroKey: string,
    remoteId: string,
    reason: SkipReason,
  ) {
    this.actions.push({
      kind: "skip",
      heroKey,
      memberId: member.memberId,
      remoteId,
      reason,
    });
  }

  download(mod: LoadoutMod) {
    const { remoteId } = mod;
    if (
      this.input.verdicts.get(remoteId)?.downloaded === true ||
      this.downloads.has(remoteId)
    ) {
      return;
    }
    this.downloads.add(remoteId);
    this.actions.push({ kind: "download", mod });
  }

  install(action: InstallAction) {
    this.download(action.mod);
    this.actions.push(action);
  }
}

const planHero = (
  plan: PlanBuilder,
  input: PlanContext,
  heroKey: string,
  records: readonly ProvenanceRecord[],
) => {
  const active = new Set(input.activeSkins.get(heroKey) ?? []);
  const changed = new Map<string, boolean>();
  const isInstalled = (remoteId: string) =>
    changed.get(remoteId) ??
    input.verdicts.get(remoteId)?.installed ??
    active.has(remoteId);
  const ranked = [...input.members].sort(
    (a, b) => tierOf(b, heroKey) - tierOf(a, heroKey),
  );
  const memberOf = (record: ProvenanceRecord) =>
    input.members.find((m) => m.memberId === record.memberId);
  const stillOffered = (record: ProvenanceRecord) => {
    const member = memberOf(record);
    if (!member) return undefined;
    const { passing, pending } = memberSkins(
      member,
      heroKey,
      input,
      input.launching,
    );
    return [...passing, ...pending].find(
      (mod) => mod.remoteId === record.placedRemoteId,
    );
  };
  // A friend with a higher tier takes the hero over only if their skin will really go on:
  // in auto mode, with none of the user's own skins left to block it. Otherwise the placed skin stays.
  const outranked = (record: ProvenanceRecord) => {
    const tier = tierOf(memberOf(record), heroKey);
    const ownSkinWouldReturn =
      record.displacedRemoteIds.length > 0 ||
      [...active].some((id) => id !== record.placedRemoteId);
    return ranked.some((member) => {
      if (member.mode !== "auto" || ownSkinWouldReturn) return false;
      if (tierOf(member, heroKey) <= tier) return false;
      const [pick] = memberSkins(member, heroKey, input, true).passing;
      return pick !== undefined && pick.remoteId !== record.placedRemoteId;
    });
  };

  let kept: ProvenanceRecord | undefined;
  const byTier = [...records].sort(
    (a, b) => tierOf(memberOf(b), heroKey) - tierOf(memberOf(a), heroKey),
  );
  for (const record of byTier) {
    const placed = isInstalled(record.placedRemoteId);
    const userOverride =
      !placed &&
      (record.state === "settled" ||
        [...active].some((id) => !record.displacedRemoteIds.includes(id)));
    if (userOverride) {
      plan.actions.push({ kind: "release", record });
      continue;
    }

    const offered =
      record.state === "undoing" ? undefined : stillOffered(record);
    if (!kept && offered && !outranked(record)) {
      kept = record;
      if (
        record.state !== "settled" &&
        !input.verdicts.get(offered.remoteId)?.pending
      ) {
        plan.install({
          kind: "install",
          mod: offered,
          record,
          uninstall: record.displacedRemoteIds.filter(isInstalled),
        });
      }
      continue;
    }

    plan.actions.push({
      kind: "restore",
      record,
      uninstall: placed ? [record.placedRemoteId] : [],
      reinstall: record.displacedRemoteIds.filter((id) => !isInstalled(id)),
    });
    active.delete(record.placedRemoteId);
    changed.set(record.placedRemoteId, false);
    for (const id of record.displacedRemoteIds) {
      active.add(id);
      changed.set(id, true);
    }
  }
  if (kept) return;

  for (const member of ranked) {
    const { passing, blocked } = memberSkins(member, heroKey, input, true);
    for (const { mod, reason } of blocked) {
      plan.skip(member, heroKey, mod.remoteId, reason);
    }
    const [pick] = passing;
    if (!pick) continue;
    if (isInstalled(pick.remoteId)) return;

    const ownSkins = [...active].sort();
    const install: InstallAction = {
      kind: "install",
      mod: pick,
      record: {
        profileId: input.profileId,
        heroKey,
        memberId: member.memberId,
        placedRemoteId: pick.remoteId,
        displacedRemoteIds: ownSkins,
        state: "pending",
      },
      uninstall: ownSkins,
    };
    if (member.mode === "auto") {
      if (ownSkins.length > 0) {
        plan.skip(member, heroKey, pick.remoteId, "own-skin");
      } else {
        plan.install(install);
      }
      return;
    }

    const replacesOwnSkin = ownSkins.length > 0;
    plan.actions.push({
      kind: "propose",
      memberId: member.memberId,
      heroKey,
      mod: pick,
      replacesOwnSkin,
    });
    // Taking the user's own skin off is a new question: an answer given without it does not cover it.
    const answer = input.accepted.get(
      friendSkinId(input.profileId, member.memberId, heroKey, pick.remoteId),
    );
    if (answer === replacesOwnSkin) plan.install(install);
    else if (input.downloadAhead.has(member.memberId)) plan.download(pick);
    return;
  }
};

/**
 * The fewest actions that bring the active profile to the squad's skins. Pure:
 * applying the plan and planning again yields an empty plan.
 */
export function planReconciliation(
  input: ReconciliationInput,
): ReconciliationPlan {
  const records = input.records.filter(
    (record) => record.profileId === input.profileId,
  );
  const heroKeys = new Set([
    ...records.map((record) => record.heroKey),
    ...input.offers.map((offer) => offer.heroKey),
  ]);

  const context: PlanContext = {
    ...input,
    filedUnderSeveralHeroes: idsFiledUnderSeveralHeroes(input.offers),
  };
  const plan = new PlanBuilder(input);
  for (const heroKey of [...heroKeys].sort()) {
    planHero(
      plan,
      context,
      heroKey,
      records.filter((record) => record.heroKey === heroKey),
    );
  }

  return plan.actions
    .map(
      (action): ReconcileAction =>
        input.gameRunning &&
        (action.kind === "install" || action.kind === "restore")
          ? { kind: "defer", action }
          : action,
    )
    .sort((a, b) => phaseOf(a) - phaseOf(b));
}
