import { beforeEach, describe, expect, it, mock } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { useLaunchFixes as UseLaunchFixes } from "@/hooks/use-launch-fixes";
import { SQUADS_HUD_LINK } from "@/lib/constants";
import type { SquadSkinsOutcome } from "@/lib/squads/squads-launch.types";
import { placeholderModFromManifest } from "@/lib/store/utils/manifest-install-state";
import type { MissingSquadSkin } from "@/lib/squads/reception";

const toastSuccess = mock((_message: string) => undefined);
const toastWarning = mock((_message: string) => undefined);
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: Object.assign(() => undefined, {
    success: toastSuccess,
    error: () => undefined,
    info: () => undefined,
    warning: toastWarning,
    dismiss: () => undefined,
  }),
}));
mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));
mock.module("@/lib/analytics", () => ({
  analytics: { start: () => ({ finish: () => false }) },
  captureMilestone: () => undefined,
}));
const actualCore = await import("@tauri-apps/api/core");
mock.module("@tauri-apps/api/core", () => ({
  ...actualCore,
  invoke: async () => null,
}));
const actualEvent = await import("@tauri-apps/api/event");
mock.module("@tauri-apps/api/event", () => ({
  ...actualEvent,
  listen: async () => () => undefined,
}));
const actualI18n = await import("react-i18next");
mock.module("react-i18next", () => ({
  ...actualI18n,
  useTranslation: () => ({ t: (key: string) => key }),
}));
const actualQuery = await import("@tanstack/react-query");
mock.module("@tanstack/react-query", () => ({
  ...actualQuery,
  useQueryClient: () => ({
    invalidateQueries: async () => undefined,
    removeQueries: () => undefined,
  }),
}));

const order: string[] = [];
const startGame = mock(async () => {
  order.push("startGame");
  return true;
});
type PrepareModFixes = ReturnType<typeof UseLaunchFixes>;
const prepareModFixes = mock<PrepareModFixes>(async () => {
  order.push("prepareModFixes");
  return true;
});
const finishSquadsHud = mock(async () => {
  order.push("finishSquadsHud");
});
const prepareSquadsHud = mock(async () => {
  order.push("prepareSquadsHud");
  return finishSquadsHud;
});
const restoreProfileGameinfo = mock(async () => false);
const stopHeroDetection = mock(() => undefined);
mock.module("@/components/providers/launch-repair", () => ({
  useStartGame: () => startGame,
}));
mock.module("@/components/providers/alert-dialog", () => ({
  useConfirm: () => async () => false,
}));
mock.module("@/components/providers/compatibility-review", () => ({
  useCompatibilityReview: () => async () => false,
}));
mock.module("@/hooks/use-game-config-alert", () => ({
  MOD_PATHS_KEY: ["mod-paths"],
}));
mock.module("@/hooks/use-hero-detection", () => ({ stopHeroDetection }));
mock.module("@/hooks/use-launch-fixes", () => ({
  useLaunchFixes: () => prepareModFixes,
}));
mock.module("@/lib/squads/use-squads-hud-launch", () => ({
  useSquadsHudLaunch: () => prepareSquadsHud,
}));
mock.module("@/hooks/use-launch-randomizer", () => ({
  useLaunchRandomizer: () => ({ randomize: async () => undefined }),
  launchRandomizerStep: () => null,
}));
mock.module("@/hooks/use-download", () => ({
  queueModDownload: () => undefined,
}));
mock.module("@/lib/gameinfo", () => ({ restoreProfileGameinfo }));
mock.module("@/lib/gameinfo-auto-reset", () => ({
  pauseGameinfoAutoReset: () => () => undefined,
}));

type Budget = {
  settle: () => Promise<void>;
  missing: () => MissingSquadSkin[];
  receive: () => Promise<SquadSkinsOutcome>;
};
const budgets: Budget[] = [];
const actualReception = await import("@/lib/squads/reception");
mock.module("@/lib/squads/reception", () => ({
  ...actualReception,
  launchReceptionBudget: () => {
    const budget = budgets.shift();
    if (!budget) throw new Error("No reception budget left");
    return budget;
  },
}));
const actualMissing = await import("@/lib/squads/launch-missing-skins");
mock.module("@/lib/squads/launch-missing-skins", () => ({
  ...actualMissing,
  resolveMissingSkins: async (skins: MissingSquadSkin[]) => ({
    skins: skins.map((skin) => ({ ...skin, files: [], allFiles: [] })),
    unlisted: 0,
  }),
  downloadMissingSkins: async () => ({
    downloaded: 1,
    missed: 0,
    cancelled: false,
  }),
}));

const { useLaunch } = await import("./use-launch");
const { useLaunchProgress } = await import("@/lib/launch-progress");
const { usePersistedStore } = await import("@/lib/store");

const missingSkin: MissingSquadSkin = {
  memberId: "alice",
  memberName: "Alice",
  heroKey: "Haze",
  mod: { remoteId: "1", submissionType: "mod" },
  listed: placeholderModFromManifest(
    "1",
    {
      enabled: false,
      shard: 0,
      currentVpks: [],
      disabledVpks: [],
      originalVpkNames: [],
    },
    [],
  ),
};

const budget = (
  receive: () => Promise<SquadSkinsOutcome>,
  missing: MissingSquadSkin[] = [],
): Budget => ({
  settle: async () => undefined,
  missing: () => missing,
  receive,
});

const renderLaunch = () => {
  const launches: ReturnType<typeof useLaunch>[] = [];
  const Probe = () => {
    launches.push(useLaunch());
    return null;
  };
  renderToStaticMarkup(<Probe />);
  const launch = launches[0];
  if (!launch) throw new Error("useLaunch did not render");
  return launch.launch;
};

/** A receive that reports when it starts and settles only when told. */
const heldReceive = () => {
  const started = Promise.withResolvers<void>();
  const outcome = Promise.withResolvers<SquadSkinsOutcome>();
  return {
    started: started.promise,
    resolve: outcome.resolve,
    receive: () => {
      started.resolve();
      return outcome.promise;
    },
  };
};

const expectNothingChangedAfterCancel = () => {
  expect(prepareModFixes).not.toHaveBeenCalled();
  expect(prepareSquadsHud).not.toHaveBeenCalled();
  expect(restoreProfileGameinfo).not.toHaveBeenCalled();
  expect(stopHeroDetection).not.toHaveBeenCalled();
  expect(startGame).not.toHaveBeenCalled();
  expect(useLaunchProgress.getState().inFlight).toBeNull();
};

describe("useLaunch cancel", () => {
  beforeEach(() => {
    for (const fn of [
      prepareModFixes,
      prepareSquadsHud,
      restoreProfileGameinfo,
      stopHeroDetection,
      startGame,
      toastSuccess,
      toastWarning,
    ]) {
      fn.mockClear();
    }
    const { experimentalFeatures } = usePersistedStore.getState();
    usePersistedStore.setState({
      experimentalFeatures: { ...experimentalFeatures, squads: true },
      syncServerUrl: "https://sync.example",
      launchMissingSkins: "download",
    });
  });

  it("stops before touching game files when cancelled during the squad skin check", async () => {
    const check = heldReceive();
    budgets.push(budget(check.receive));
    const launch = renderLaunch()();

    await check.started;
    await useLaunchProgress.getState().cancel();
    check.resolve({ kind: "none" });
    await launch;

    expectNothingChangedAfterCancel();
  });

  it("stops before touching game files when cancelled while friends' skins go on", async () => {
    const placement = heldReceive();
    budgets.push(
      budget(async () => ({ kind: "none" }), [missingSkin]),
      budget(placement.receive),
    );
    const launch = renderLaunch()();

    await placement.started;
    await useLaunchProgress.getState().cancel();
    placement.resolve({ kind: "placed", count: 1 });
    await launch;

    expectNothingChangedAfterCancel();
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(toastWarning).not.toHaveBeenCalled();
  });

  it("says once, as the game starts, that friends' skins were left out", async () => {
    budgets.push(
      budget(async () => ({ kind: "placed", count: 1 }), [missingSkin]),
      budget(async () => ({ kind: "placed", count: 1 })),
    );

    await renderLaunch()();

    expect(startGame).toHaveBeenCalledTimes(1);
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(toastWarning.mock.calls.map(([title]) => title)).toEqual([
      "squadStatus.launch.notReady",
    ]);
  });
});

describe("useLaunch checklist", () => {
  it("comes back while mods are fixed after a question replaced it", async () => {
    usePersistedStore.setState({ syncServerUrl: null });
    budgets.push(budget(async () => ({ kind: "none" })));
    const shown: (string | null | undefined)[] = [];
    const record = () =>
      shown.push(useLaunchProgress.getState().progress?.current);
    prepareModFixes.mockImplementationOnce(
      async (_profile, { beforeDialog, beforeFix }) => {
        beforeDialog();
        record();
        beforeFix();
        record();
        return true;
      },
    );

    await renderLaunch()();

    expect(shown).toEqual([undefined, "fixingMods"]);
  });
});

describe("useLaunch icon HUD", () => {
  beforeEach(() => {
    order.length = 0;
    prepareModFixes.mockClear();
    usePersistedStore.setState({ syncServerUrl: null });
  });

  it("moves the icon HUD last after every other launch step, right before the game starts", async () => {
    budgets.push(budget(async () => ({ kind: "none" })));

    await renderLaunch()();

    expect(order).toEqual([
      "prepareSquadsHud",
      "prepareModFixes",
      "finishSquadsHud",
      "startGame",
    ]);
  });

  it("removes the prepared portrait HUD when the launch stops before the game starts", async () => {
    budgets.push(budget(async () => ({ kind: "none" })));
    prepareSquadsHud.mockImplementationOnce(async () => {
      order.push("prepareSquadsHud");
      usePersistedStore.getState().addLocalMod({
        ...missingSkin.listed,
        remoteId: "local-hud",
        remoteUrl: SQUADS_HUD_LINK,
      });
      return finishSquadsHud;
    });
    prepareModFixes.mockImplementationOnce(async () => false);

    await renderLaunch()();

    expect(order).toEqual(["prepareSquadsHud"]);
    expect(usePersistedStore.getState().localMods).toHaveLength(0);
  });

  it("honors a cancellation while ordering the portrait HUD", async () => {
    budgets.push(budget(async () => ({ kind: "none" })));
    finishSquadsHud.mockImplementationOnce(async () => {
      await useLaunchProgress.getState().cancel();
    });

    await renderLaunch()();

    expect(order).toEqual(["prepareSquadsHud", "prepareModFixes"]);
    expect(useLaunchProgress.getState().inFlight).toBeNull();
  });
});
