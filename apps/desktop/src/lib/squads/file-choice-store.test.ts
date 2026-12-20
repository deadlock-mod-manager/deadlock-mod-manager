import { describe, expect, it, mock } from "bun:test";
import type { State } from "@/lib/store";
import type { ModFileTree } from "@/types/mods";
import { createProfileId } from "@/types/profiles";
import { squadOffers } from "./offers";
import { dismissedKey } from "./reconcile";
import type { SquadMemberState } from "./reconcile.types";

const keepSquadDownload = mock((_remoteId: string) => undefined);
const storeState: Pick<State, "localMods" | "keepSquadDownload"> = {
  localMods: [],
  keepSquadDownload,
};
const toastDescriptions: string[] = [];

mock.module("@/lib/store", () => ({
  usePersistedStore: { getState: () => storeState },
}));
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: {
    dismiss: () => undefined,
    info: (_title: string, { description }: { description: string }) => {
      toastDescriptions.push(description);
    },
  },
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
  awaitsSharedFileChoice,
  chooseSharedVariant,
  markNeedsFileChoice,
  markNeedsVariantChoice,
  retrySharedFileChoices,
  useNeedsFileChoice,
} = await import("./file-choice-store");
const { failedSkinKeys, failProposal, useSquadProposals } =
  await import("./proposals");
const { requestReception, setReceptionCycle } = await import("./reception");

const needsFileChoice = (remoteId: string) =>
  useNeedsFileChoice.getState().mods.has(remoteId);

const sharing = (
  remoteId: string,
  selectedFiles?: string[],
  heroKey = "haze",
) => {
  const member: SquadMemberState = {
    memberId: "ivy",
    mode: "auto",
    online: true,
    published: {
      revision: 1,
      loadout: {
        version: "1",
        heroes: [
          {
            heroKey,
            mods: [{ remoteId, submissionType: "mod", selectedFiles }],
          },
        ],
      },
    },
  };
  return squadOffers([member]);
};

const fail = (remoteId: string, heroKey = "haze") =>
  failProposal({
    profileId: createProfileId("profile-a"),
    memberId: "ivy",
    heroKey,
    remoteId,
    memberName: "Ivy",
    modName: remoteId,
    replacesOwnSkin: false,
  });

const failed = (remoteId: string, heroKey = "haze") =>
  failedSkinKeys().includes(dismissedKey("ivy", heroKey, remoteId));

describe("friend skins that need a file choice", () => {
  it("tries again once the friend shares a new file choice, and only once per choice", () => {
    markNeedsFileChoice("multi", "Multi", undefined);
    fail("multi");

    retrySharedFileChoices(sharing("multi"), new Set());
    expect(failed("multi")).toBe(true);

    retrySharedFileChoices(sharing("multi", ["b.zip", "a.zip"]), new Set());
    expect(failed("multi")).toBe(false);

    markNeedsFileChoice("multi", "Multi", ["a.zip", "b.zip"]);
    fail("multi");
    retrySharedFileChoices(sharing("multi", ["b.zip", "a.zip"]), new Set());
    expect(failed("multi")).toBe(true);
  });

  it("stops retrying a skin once it is in the library and drops its stale entry, pass after pass", () => {
    markNeedsFileChoice("owned", "Owned", undefined);
    fail("owned");

    for (let pass = 0; pass < 3; pass++) {
      retrySharedFileChoices(sharing("owned", ["new.zip"]), new Set(["owned"]));
    }

    expect(failed("owned")).toBe(true);
    expect(needsFileChoice("owned")).toBe(false);
  });

  it("waits instead of failing while an untried selection has not been downloaded yet", () => {
    markNeedsFileChoice("waiting", "Waiting", undefined);

    expect(awaitsSharedFileChoice({ remoteId: "waiting" })).toBe(true);
    expect(
      awaitsSharedFileChoice({
        remoteId: "waiting",
        selectedFiles: ["new.zip"],
      }),
    ).toBe(false);
  });

  it("leaves skins being retried with a new selection out of the toast", () => {
    markNeedsFileChoice("first", "First", undefined);
    retrySharedFileChoices(sharing("first", ["new.zip"]), new Set());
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

    retrySharedFileChoices(sharing("variants"), new Set(["variants"]));
    expect(needsFileChoice("variants")).toBe(true);
    retrySharedFileChoices(sharing("variants"), new Set());
    expect(needsFileChoice("variants")).toBe(false);
  });

  it("keep the user's pick and try the skin again, without answering for them", async () => {
    const triggers: string[] = [];
    setReceptionCycle(async (trigger) => {
      triggers.push(trigger);
      return { kind: "blocked" };
    });
    markNeedsVariantChoice("variants", "Variants", tree, {});
    fail("variants");
    fail("other", "wraith");
    keepSquadDownload.mockClear();

    chooseSharedVariant("variants", tree);
    await requestReception("poll");
    setReceptionCycle(null);

    expect(needsFileChoice("variants")).toBe(false);
    expect(failed("variants")).toBe(false);
    expect(failed("other", "wraith")).toBe(true);
    expect(
      [...useSquadProposals.getState().proposals.values()].some(
        (proposal) => proposal.status === "accepted",
      ),
    ).toBe(false);
    expect(keepSquadDownload).not.toHaveBeenCalled();
    expect(triggers).toEqual(["change"]);
  });
});
