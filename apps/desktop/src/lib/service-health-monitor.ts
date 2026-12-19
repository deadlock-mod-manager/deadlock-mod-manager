import type {
  FetchStatus,
  QueryClient,
  QueryStatus,
} from "@tanstack/react-query";
import {
  HEALTH_CONFIRM_INTERVAL,
  HEALTH_DUE_POLL_INTERVAL,
  HEALTH_MIN_CHECK_GAP,
  HEALTH_UNHEALTHY_INTERVAL,
  HEALTH_VERIFY_INTERVAL,
} from "@/lib/query-constants";
import { apiHealthQuery, authHealthQuery } from "@/lib/service-health-queries";
import type {
  ApiHealthData,
  ApiStatus,
  AuthHealthData,
  AuthStatus,
  MonitoredService,
} from "@/types/service-health";

interface HealthQuerySnapshot<TData> {
  data: TData | undefined;
  status: QueryStatus;
  fetchStatus: FetchStatus;
}

const isFirstCheckRunning = <TData>(query: HealthQuerySnapshot<TData>) =>
  query.status === "pending" && query.fetchStatus === "fetching";

export const apiStatusOf = (
  query: HealthQuerySnapshot<ApiHealthData>,
): ApiStatus => {
  if (isFirstCheckRunning(query)) return "unknown";
  if (query.status === "error" || !query.data) return "offline";
  const { db, redis } = query.data;
  if (!db.alive) return "offline";
  if (redis.configured && !redis.alive) return "degraded";
  return "healthy";
};

export const authStatusOf = (
  query: HealthQuerySnapshot<AuthHealthData>,
): AuthStatus => {
  if (isFirstCheckRunning(query)) return "unknown";
  if (query.status === "error" || query.data?.status !== "ok") return "offline";
  return "online";
};

const HEALTH_QUERIES = { api: apiHealthQuery, auth: authHealthQuery } as const;

const MONITORED_SERVICES: readonly MonitoredService[] = ["api", "auth"];

/**
 * Decides when the health queries run again. A service is checked when real
 * traffic disagrees with what its indicator shows, when the user asks, or when
 * nothing has confirmed it for a while, and never while the window is hidden.
 */
export const createServiceHealthMonitor = ({
  queryClient,
  isWindowVisible,
}: {
  queryClient: QueryClient;
  isWindowVisible: () => Promise<boolean>;
}) => {
  const confirmedAt = { api: 0, auth: 0 } satisfies Record<
    MonitoredService,
    number
  >;

  const isShownHealthy = (service: MonitoredService): boolean => {
    if (service === "api") {
      const state = queryClient.getQueryState(apiHealthQuery.queryKey);
      return state !== undefined && apiStatusOf(state) === "healthy";
    }
    const state = queryClient.getQueryState(authHealthQuery.queryKey);
    return state !== undefined && authStatusOf(state) === "online";
  };

  const stateOf = (service: MonitoredService) =>
    queryClient.getQueryState(HEALTH_QUERIES[service].queryKey);

  const isIdle = (service: MonitoredService) =>
    stateOf(service)?.fetchStatus === "idle";

  const couldNotBeReached = (service: MonitoredService) =>
    stateOf(service)?.status === "error";

  const sinceLastCheck = (service: MonitoredService): number => {
    const state = stateOf(service);
    return (
      Date.now() -
      Math.max(state?.dataUpdatedAt ?? 0, state?.errorUpdatedAt ?? 0)
    );
  };

  const check = (service: MonitoredService) =>
    queryClient.refetchQueries(
      {
        queryKey: HEALTH_QUERIES[service].queryKey,
        exact: true,
        type: "active",
      },
      { cancelRefetch: false },
    );

  // Each caller asks again after waiting on the window, because another
  // trigger's check may have run and finished during that wait.
  const recheck = async (
    service: MonitoredService,
    minimumGap: number,
  ): Promise<void> => {
    const mayCheck = () =>
      isIdle(service) && sinceLastCheck(service) >= minimumGap;
    if (!mayCheck() || !(await isWindowVisible()) || !mayCheck()) return;
    await check(service);
  };

  const isDue = (service: MonitoredService): boolean => {
    if (!isIdle(service)) return false;
    const sinceCheck = sinceLastCheck(service);
    if (!isShownHealthy(service))
      return sinceCheck >= HEALTH_UNHEALTHY_INTERVAL;
    return (
      sinceCheck >= HEALTH_VERIFY_INTERVAL ||
      Math.min(sinceCheck, Date.now() - confirmedAt[service]) >=
        HEALTH_CONFIRM_INTERVAL
    );
  };

  const checkDueServices = async (): Promise<void> => {
    if (!MONITORED_SERVICES.some(isDue) || !(await isWindowVisible())) return;
    await Promise.all(MONITORED_SERVICES.filter(isDue).map(check));
  };

  return {
    /** Records whether a real request to the service got an answer from it. */
    observe: async (
      service: MonitoredService,
      answered: boolean,
    ): Promise<void> => {
      // One endpoint can keep failing while the service is fine, and a service
      // that is down fails every request, so neither repeats a recent check.
      if (!answered) return recheck(service, HEALTH_UNHEALTHY_INTERVAL);
      if (isShownHealthy(service)) confirmedAt[service] = Date.now();
      // An answer from either service means the network is back, so a service
      // whose last check never reached it is worth checking again.
      await Promise.all(
        MONITORED_SERVICES.filter(couldNotBeReached).map((unreached) =>
          recheck(unreached, HEALTH_MIN_CHECK_GAP),
        ),
      );
    },
    refresh: (service: MonitoredService) =>
      recheck(service, HEALTH_MIN_CHECK_GAP),
    start: (): (() => void) => {
      const timer = setInterval(
        () => void checkDueServices(),
        HEALTH_DUE_POLL_INTERVAL,
      );
      return () => clearInterval(timer);
    },
  };
};
