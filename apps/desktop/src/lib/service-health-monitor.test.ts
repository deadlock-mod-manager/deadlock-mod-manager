import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
  mock,
} from "bun:test";
import type { ApiHealthData } from "@/types/service-health";

// React Query decides at import whether a window exists, and only runs
// refetch intervals when one does. Without one, an interval put back on the
// health queries would not show up in the counts.
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: globalThis,
});
afterAll(() => {
  if (originalWindow) {
    Object.defineProperty(globalThis, "window", originalWindow);
  } else {
    Reflect.deleteProperty(globalThis, "window");
  }
});

const healthy: ApiHealthData = {
  status: "ok",
  db: { alive: true },
  redis: { alive: true, configured: true },
  version: "test",
  spec: "test",
};
const degraded: ApiHealthData = {
  ...healthy,
  redis: { alive: false, configured: true },
};

const checks = { api: 0, auth: 0 };
let apiAnswer: ApiHealthData | null = healthy;
let authAnswers = true;
let windowVisible = true;

mock.module("@/lib/api-client", () => ({
  getApiHealth: async () => {
    checks.api += 1;
    if (!apiAnswer) throw new Error("API unreachable");
    return apiAnswer;
  },
}));
mock.module("@/lib/auth/health", () => ({
  getAuthHealth: async () => {
    checks.auth += 1;
    if (!authAnswers) throw new Error("Auth unreachable");
    return { status: "ok" };
  },
}));

const { QueryClient, QueryObserver } = await import("@tanstack/react-query");
const { apiHealthQuery, authHealthQuery } =
  await import("./service-health-queries");
const { apiStatusOf, createServiceHealthMonitor } =
  await import("./service-health-monitor");

const MINUTE = 60 * 1000;

const settlePromises = async () => {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
};

const advance = async (duration: number) => {
  for (let elapsed = 0; elapsed < duration; elapsed += 1000) {
    jest.advanceTimersByTime(1000);
    await settlePromises();
  }
};

const openBottomBar = async () => {
  const queryClient = new QueryClient();
  const monitor = createServiceHealthMonitor({
    queryClient,
    isWindowVisible: async () => windowVisible,
  });
  const api = new QueryObserver(queryClient, apiHealthQuery);
  const stops = [
    api.subscribe(() => {}),
    new QueryObserver(queryClient, authHealthQuery).subscribe(() => {}),
    monitor.start(),
  ];
  await advance(1000);
  return {
    monitor,
    apiStatus: () => apiStatusOf(api.getCurrentResult()),
    close: () => {
      for (const stop of stops) stop();
    },
  };
};

describe("service health monitor", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    checks.api = 0;
    checks.auth = 0;
    apiAnswer = healthy;
    authAnswers = true;
    windowVisible = true;
  });
  afterEach(() => jest.useRealTimers());

  it("checks an idle healthy client once at launch, then every 15 minutes", async () => {
    const bar = await openBottomBar();

    await advance(10 * MINUTE);
    expect(checks).toEqual({ api: 1, auth: 1 });

    await advance(6 * MINUTE);
    expect(checks).toEqual({ api: 2, auth: 2 });
    bar.close();
  });

  // Answered requests cannot show a degraded API, so they only postpone the
  // check for so long.
  it("postpones the periodic check while requests are answered, for up to an hour", async () => {
    const bar = await openBottomBar();
    const useApiFor = async (minutes: number) => {
      for (let minute = 0; minute < minutes; minute += 5) {
        await advance(5 * MINUTE);
        await bar.monitor.observe("api", true);
      }
    };

    await useApiFor(30);
    expect(checks.api).toBe(1);
    expect(checks.auth).toBeGreaterThan(1);

    await useApiFor(35);
    expect(checks.api).toBe(2);
    bar.close();
  });

  // One broken endpoint must not turn every failed request into a check.
  it("checks when a request fails or the tooltip opens, unless a check just ran", async () => {
    const bar = await openBottomBar();
    await advance(6 * MINUTE);

    await bar.monitor.observe("api", false);
    await bar.monitor.refresh("api");
    expect(checks.api).toBe(2);
    expect(bar.apiStatus()).toBe("healthy");

    await advance(MINUTE);
    await bar.monitor.observe("api", false);
    expect(checks.api).toBe(2);
    await bar.monitor.refresh("api");
    expect(checks.api).toBe(3);
    bar.close();
  });

  it("leaves unreachable services alone on failures and rechecks them once a request is answered", async () => {
    apiAnswer = null;
    authAnswers = false;
    const bar = await openBottomBar();
    await advance(2 * MINUTE);
    expect(bar.apiStatus()).toBe("offline");
    const whileDown = { ...checks };

    await bar.monitor.observe("api", false);
    expect(checks).toEqual(whileDown);

    apiAnswer = healthy;
    authAnswers = true;
    await bar.monitor.observe("api", true);
    expect(bar.apiStatus()).toBe("healthy");
    expect(checks.auth).toBe(whileDown.auth + 1);
    bar.close();
  });

  // With the database down the API still answers some requests, and every
  // client rechecking on each of them would add load to a failing service.
  it("does not recheck an outage the API reported because other requests are answered", async () => {
    apiAnswer = { ...healthy, db: { alive: false } };
    const bar = await openBottomBar();
    await advance(2 * MINUTE);

    await bar.monitor.observe("api", true);
    await bar.monitor.observe("api", false);

    expect(bar.apiStatus()).toBe("offline");
    expect(checks.api).toBe(1);
    bar.close();
  });

  // Redis being down leaves ordinary requests working, so their answers must
  // not keep postponing the check that notices its recovery.
  it("rechecks a degraded API every 5 minutes even while requests are answered", async () => {
    apiAnswer = degraded;
    const bar = await openBottomBar();
    expect(bar.apiStatus()).toBe("degraded");

    apiAnswer = healthy;
    for (let minute = 0; minute < 6; minute++) {
      await advance(MINUTE);
      await bar.monitor.observe("api", true);
    }

    expect(checks.api).toBe(2);
    expect(bar.apiStatus()).toBe("healthy");
    bar.close();
  });

  it("makes no checks while the window is hidden and catches up once it shows", async () => {
    const bar = await openBottomBar();
    windowVisible = false;

    await advance(30 * MINUTE);
    await bar.monitor.observe("api", false);
    await bar.monitor.refresh("auth");
    expect(checks).toEqual({ api: 1, auth: 1 });

    windowVisible = true;
    await advance(MINUTE);
    expect(checks).toEqual({ api: 2, auth: 2 });
    bar.close();
  });
});
