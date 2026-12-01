import { describe, expect, it, mock } from "bun:test";
import { setImmediate } from "node:timers/promises";
import type { State } from "@/lib/store";
import type { ModFileTree } from "@/types/mods";
import { createProfileId } from "@/types/profiles";
import type { SquadProposal } from "./reception";
import { dismissedKey } from "./reconcile";
import type { SquadMemberState } from "./reconcile.types";

const keepSquadDownload = mock((_remoteId: string) => undefined);
const storeState: Pick<
  State,
  | "syncServerUrl"
  | "experimentalFeatures"
  | "dismissFriendSkin"
  | "localMods"
  | "keepSquadDownload"
  | "keepOwnSkinHeroes"
  | "setKeepOwnSkin"
> = {
  syncServerUrl: "https://sync.example.com",
  experimentalFeatures: {
    "custom-maps": false,
    "mod-foundry": false,
    "performance-configs": false,
    "cloud-backup": false,
    plugins: false,
    squads: true,
  },
  dismissFriendSkin: () => undefined,
  localMods: [],
  keepSquadDownload,
  keepOwnSkinHeroes: [],
  setKeepOwnSkin: (heroKey, keep) => {
    storeState.keepOwnSkinHeroes = keep ? [heroKey] : [];
  },
};

const toastDescriptions: string[] = [];
const dismissedToasts: string[] = [];

mock.module("@/lib/store", () => ({
  usePersistedStore: { getState: () => storeState },
}));
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: Object.assign(() => undefined, {
    dismiss: (id: string) => {
      dismissedToasts.push(id);
    },
    info: (_title: string, { description }: { description: string }) => {
      toastDescriptions.push(description);
    },
  }),
}));
mock.module("@/lib/i18n", () => ({
  default: {
    t: (key: string, params?: { mod?: string }) => params?.mod ?? key,
  },
}));
mock.module("@/lib/logger", () => {
  const log = {
    withMetadata: () => log,
    withError: () => log,
    warn: () => undefined,
    info: () => undefined,
  };
  return { createLogger: () => log, default: log };
});

const {
  acceptProposal,
  announceProposal,
  changingFiles,
  chooseSharedVariant,
  ignoreProposal,
  isProposalAccepted,
  keepOwnSkin,
  launchReceptionBudget,
  markNeedsFileChoice,
  markNeedsVariantChoice,
  needsFileChoice,
  receptionSession,
  requestReception,
  retrySharedFileChoices,
  setReceptionCycle,
  settleKeptHeroProposals,
  settleProposal,
  settleWithdrawnProposals,
  undownloadedReadiness,
  useSquadProposals,
} = await import("./reception");

const notCancelled = new AbortController().signal;

describe("squad reception queue", () => {
  it("never runs two cycles at once and folds requests into the one waiting", async () => {
    const events: string[] = [];
    const first = Promise.withResolvers<void>();
    setReceptionCycle(async (trigger) => {
      events.push(`start ${trigger}`);
      if (trigger === "startup") await first.promise;
      events.push(`end ${trigger}`);
    });

    const startup = requestReception("startup");
    expect(requestReception("signIn")).toBe(startup);
    await setImmediate();
    const poll = requestReception("poll");
    expect(requestReception("change")).toBe(poll);
    first.resolve();
    await Promise.all([startup, poll]);

    expect(events).toEqual([
      "start startup",
      "end startup",
      "start poll",
      "end poll",
    ]);
  });

  it("keeps the queue going after a cycle throws", async () => {
    const ran: string[] = [];
    setReceptionCycle(async (trigger) => {
      ran.push(trigger);
      if (trigger === "poll") throw new Error("server down");
    });

    await requestReception("poll");
    await requestReception("gameClosed");

    expect(ran).toEqual(["poll", "gameClosed"]);
  });

  it("lets the launch wait for a swap in flight but not for a cycle still fetching", async () => {
    const fetching = Promise.withResolvers<void>();
    const swapping = Promise.withResolvers<void>();
    setReceptionCycle(() => fetching.promise);
    const background = requestReception("poll");

    await launchReceptionBudget(notCancelled, 60_000).settle();

    let swapped = false;
    void changingFiles(async () => {
      await swapping.promise;
      swapped = true;
    });
    const settled = launchReceptionBudget(notCancelled, 60_000).settle();
    swapping.resolve();
    await settled;
    expect(swapped).toBe(true);
    fetching.resolve();
    await background;
  });

  it("stops waiting at the launch deadline and tells the cycle to start no new swap", async () => {
    let deadline: AbortSignal | undefined;
    setReceptionCycle(async (_, signal) => {
      deadline = signal;
      await new Promise((resolve) =>
        signal?.addEventListener("abort", resolve),
      );
    });

    await launchReceptionBudget(notCancelled, 1).receive();

    expect(deadline?.aborted).toBe(true);
  });

  it("waits past the launch deadline for a swap that has begun", async () => {
    const deadlinePassed = Promise.withResolvers<void>();
    const swapping = Promise.withResolvers<void>();
    let swapped = false;
    setReceptionCycle((_, signal) =>
      changingFiles(async () => {
        signal?.addEventListener("abort", () => deadlinePassed.resolve());
        await swapping.promise;
        swapped = true;
      }),
    );

    const received = launchReceptionBudget(notCancelled, 1)
      .receive()
      .then(() => swapped);
    await deadlinePassed.promise;
    await setImmediate();
    swapping.resolve();

    expect(await received).toBe(true);
  });

  it("on launch cancel stops the cycle's new swaps and its own wait at once", async () => {
    let deadline: AbortSignal | undefined;
    const cycleStarted = Promise.withResolvers<void>();
    const fetching = Promise.withResolvers<void>();
    setReceptionCycle(async (_, signal) => {
      deadline = signal;
      cycleStarted.resolve();
      await fetching.promise;
    });
    const cancel = new AbortController();

    const received = launchReceptionBudget(cancel.signal, 60_000).receive();
    await cycleStarted.promise;
    cancel.abort();

    expect(await received).toEqual({ kind: "skipped" });
    expect(deadline?.aborted).toBe(true);
    fetching.resolve();
  });

  it("skips the launch step without a sync server", async () => {
    const ran: string[] = [];
    setReceptionCycle(async (trigger) => {
      ran.push(trigger);
    });
    storeState.syncServerUrl = null;

    await launchReceptionBudget(notCancelled, 1).receive();

    expect(ran).toEqual([]);
  });
});

const proposal = (
  memberId: string,
  remoteId: string,
  replacesOwnSkin = false,
): SquadProposal => ({
  key: `${replacesOwnSkin ? "propose-own" : "propose"}:${memberId}:haze:${remoteId}`,
  profileId: createProfileId("profile-a"),
  memberId,
  memberName: memberId,
  heroKey: "haze",
  remoteId,
  modName: remoteId,
  replacesOwnSkin,
});
const accepted = (entry: SquadProposal) =>
  isProposalAccepted(useSquadProposals.getState().accepted, entry);

describe("squad proposal notices", () => {
  it("announces a proposal once, and again when the pick or the question changes", () => {
    expect(announceProposal(proposal("alice", "h1"))).toBe(true);
    expect(announceProposal(proposal("alice", "h1"))).toBe(false);
    expect(announceProposal(proposal("alice", "h2"))).toBe(true);
    expect(announceProposal(proposal("alice", "h1"))).toBe(true);
    expect(announceProposal(proposal("alice", "h1", true))).toBe(true);
    expect(announceProposal(proposal("bob", "h1"))).toBe(true);
  });

  it("keeps an answer until the skin is refused, then asks again if it is offered again", () => {
    setReceptionCycle(null);
    const offer = proposal("carol", "h1");
    acceptProposal(offer);

    expect(announceProposal(offer)).toBe(false);
    expect(accepted(offer)).toBe(true);
    expect(keepSquadDownload).toHaveBeenCalledWith(offer.remoteId);

    settleProposal(offer);

    expect(accepted(offer)).toBe(false);
    expect(announceProposal(offer)).toBe(true);
  });

  it("asks again about an ignored skin offered later", () => {
    const offer = proposal("dave", "h1");
    announceProposal(offer);
    ignoreProposal(offer);

    expect(announceProposal(offer)).toBe(true);
  });

  it("drops the answer to a pick the friend replaced", () => {
    setReceptionCycle(null);
    const first = proposal("erin", "h1");
    acceptProposal(first);
    announceProposal(proposal("erin", "h2"));

    expect(accepted(first)).toBe(false);
    expect(announceProposal(first)).toBe(true);
  });

  it("voids an Install answer once the friend stops listing the skin, installed or still downloading, so listing it again asks again", () => {
    setReceptionCycle(null);
    const offer = proposal("frank", "h1");
    const otherProfile = { ...offer, profileId: createProfileId("profile-b") };
    acceptProposal(offer);
    acceptProposal(otherProfile);

    settleWithdrawnProposals({
      publishing: new Set(["frank"]),
      offered: new Set([dismissedKey("frank", "haze", "h2")]),
    });

    expect(accepted(offer)).toBe(false);
    expect(accepted(otherProfile)).toBe(false);
    expect(announceProposal(offer)).toBe(true);
  });

  it("keeps the answer while the friend still lists the skin, even unpublished for a while", () => {
    setReceptionCycle(null);
    const offer = proposal("gina", "h1");
    acceptProposal(offer);

    settleWithdrawnProposals({
      publishing: new Set(["gina"]),
      offered: new Set([dismissedKey("gina", "haze", "h1")]),
    });
    settleWithdrawnProposals({ publishing: new Set(), offered: new Set() });

    expect(accepted(offer)).toBe(true);
    expect(announceProposal(offer)).toBe(false);
  });

  describe("keeping the user's own skin on a hero", () => {
    it("closes the question and voids its Install answer, so letting friends' skins back asks again", () => {
      setReceptionCycle(null);
      const offer = proposal("jade", "h1");
      const other = proposal("kim", "h2");
      acceptProposal(offer);
      useSquadProposals.getState().setProposals([offer, other]);

      keepOwnSkin("haze");

      expect(storeState.keepOwnSkinHeroes).toEqual(["haze"]);
      expect(accepted(offer)).toBe(false);
      expect(dismissedToasts).toContain(
        `${offer.profileId}:${dismissedKey("jade", "haze", "h1")}`,
      );
      expect(useSquadProposals.getState().proposals).toEqual([]);

      storeState.keepOwnSkinHeroes = [];
      expect(announceProposal(offer)).toBe(true);
    });

    it("voids an answer the planner can no longer see once the hero is kept", () => {
      setReceptionCycle(null);
      const offer = proposal("lou", "h1");
      acceptProposal(offer);

      settleKeptHeroProposals(new Set(["haze"]));

      expect(accepted(offer)).toBe(false);
      expect(announceProposal(offer)).toBe(true);
    });

    it("ignores Install from a toast left open for a kept hero", () => {
      setReceptionCycle(null);
      const offer = proposal("max", "h1");
      storeState.keepOwnSkinHeroes = ["haze"];
      keepSquadDownload.mockClear();

      acceptProposal(offer);
      storeState.keepOwnSkinHeroes = [];

      expect(accepted(offer)).toBe(false);
      expect(keepSquadDownload).not.toHaveBeenCalled();
    });
  });

  it("announces an unanswered proposal again, once, after the friend removes and re-adds it", () => {
    const offer = proposal("hugo", "h1");
    announceProposal(offer);

    settleWithdrawnProposals({
      publishing: new Set(["hugo"]),
      offered: new Set(),
    });

    expect(announceProposal(offer)).toBe(true);
    expect(announceProposal(offer)).toBe(false);
  });
});

const sharing = (
  remoteId: string,
  selectedFiles?: string[],
): SquadMemberState => ({
  memberId: "ivy",
  mode: "auto",
  online: true,
  published: {
    revision: 1,
    loadout: {
      version: "1",
      heroes: [
        {
          heroKey: "haze",
          mods: [{ remoteId, submissionType: "mod", selectedFiles }],
        },
      ],
    },
  },
});

describe("friend skins that need a file choice", () => {
  const failedKey = dismissedKey("ivy", "haze", "multi");

  it("tries again once the friend shares a new file choice, and only once per choice", () => {
    markNeedsFileChoice("multi", "Multi", undefined);
    receptionSession.failed.add(failedKey);

    retrySharedFileChoices([sharing("multi")], new Set());
    expect(receptionSession.failed.has(failedKey)).toBe(true);

    retrySharedFileChoices([sharing("multi", ["b.zip", "a.zip"])], new Set());
    expect(receptionSession.failed.has(failedKey)).toBe(false);

    markNeedsFileChoice("multi", "Multi", ["a.zip", "b.zip"]);
    receptionSession.failed.add(failedKey);
    retrySharedFileChoices([sharing("multi", ["b.zip", "a.zip"])], new Set());
    expect(receptionSession.failed.has(failedKey)).toBe(true);
  });

  it("stops retrying a skin once it is in the library and drops its stale entry, pass after pass", () => {
    const ownedKey = dismissedKey("ivy", "haze", "owned");
    markNeedsFileChoice("owned", "Owned", undefined);
    receptionSession.failed.add(ownedKey);

    for (let pass = 0; pass < 3; pass++) {
      retrySharedFileChoices(
        [sharing("owned", ["new.zip"])],
        new Set(["owned"]),
      );
    }

    expect(receptionSession.failed.has(ownedKey)).toBe(true);
    expect(needsFileChoice("owned")).toBe(false);
  });

  it("waits instead of failing while an untried selection has not been downloaded yet", () => {
    markNeedsFileChoice("waiting", "Waiting", undefined);

    expect(
      undownloadedReadiness({ remoteId: "waiting", submissionType: "mod" }),
    ).toBe("never");
    expect(
      undownloadedReadiness({
        remoteId: "waiting",
        submissionType: "mod",
        selectedFiles: ["new.zip"],
      }),
    ).toBe("notYet");
    expect(undownloadedReadiness(undefined)).toBe("notYet");
  });

  it("leaves skins being retried with a new selection out of the toast", () => {
    markNeedsFileChoice("first", "First", undefined);
    retrySharedFileChoices([sharing("first", ["new.zip"])], new Set());
    markNeedsFileChoice("second", "Second", undefined);

    expect(toastDescriptions.at(-1)).not.toContain("First");
    expect(toastDescriptions.at(-1)).toContain("Second");
  });
});

describe("friend skins that need a pick between their VPKs", () => {
  const tree: ModFileTree = {
    files: [],
    total_files: 2,
    has_multiple_files: true,
  };

  it("are offered on the friend's row, not in a toast, while they stay downloaded", () => {
    const toasts = toastDescriptions.length;
    markNeedsVariantChoice("variants", "Variants", tree, {});
    expect(toastDescriptions).toHaveLength(toasts);

    retrySharedFileChoices([sharing("variants")], new Set(["variants"]));
    expect(needsFileChoice("variants")).toBe(true);
    retrySharedFileChoices([sharing("variants")], new Set());
    expect(needsFileChoice("variants")).toBe(false);
  });

  it("keep the user's pick and try the skin again, without answering for them", async () => {
    const triggers: string[] = [];
    setReceptionCycle(async (trigger) => {
      triggers.push(trigger);
    });
    const failed = dismissedKey("ivy", "haze", "variants");
    const other = dismissedKey("ivy", "wraith", "other");
    markNeedsVariantChoice("variants", "Variants", tree, {});
    receptionSession.failed.add(failed);
    receptionSession.failed.add(other);
    const { accepted } = useSquadProposals.getState();
    keepSquadDownload.mockClear();

    chooseSharedVariant("variants", tree);
    await requestReception("poll");
    setReceptionCycle(null);

    expect(receptionSession.chosen.get("variants")).toBe(tree);
    expect(needsFileChoice("variants")).toBe(false);
    expect(receptionSession.failed.has(failed)).toBe(false);
    expect(receptionSession.failed.has(other)).toBe(true);
    expect(useSquadProposals.getState().accepted).toBe(accepted);
    expect(keepSquadDownload).not.toHaveBeenCalled();
    expect(triggers).toEqual(["change"]);
  });
});
