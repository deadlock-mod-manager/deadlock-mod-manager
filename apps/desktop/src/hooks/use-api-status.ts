import { useQuery } from "@tanstack/react-query";
import { getApiHealth } from "@/lib/api-client";
import {
  REFETCH_INTERVAL_API_HEALTH,
  STALE_TIME_API,
} from "@/lib/query-constants";

export type ApiStatus = "healthy" | "degraded" | "offline" | "unknown";

export interface ApiHealthData {
  status: string;
  db: { alive: boolean };
  redis: { alive: boolean; configured: boolean };
  version: string;
  spec: string;
}

export const resolveApiStatus = (
  data: ApiHealthData | undefined,
  query: { isLoading: boolean; isError: boolean },
): ApiStatus => {
  if (query.isLoading && !data) return "unknown";
  if (query.isError || !data) return "offline";
  if (!data.db.alive) return "offline";
  if (data.redis.configured && !data.redis.alive) return "degraded";
  // The API sets status "degraded" when only Redis is down, so status is checked last.
  if (data.status !== "ok") return "offline";
  return "healthy";
};

export const useApiStatus = () => {
  const { data, isLoading, error, isError } = useQuery({
    queryKey: ["api-health"],
    queryFn: getApiHealth,
    staleTime: STALE_TIME_API,
    refetchInterval: REFETCH_INTERVAL_API_HEALTH,
    refetchOnWindowFocus: false,
    retry: 2,
    retryDelay: 5000,
    meta: { skipGlobalErrorHandler: true },
  });

  return {
    status: resolveApiStatus(data, { isLoading, isError }),
    data,
    isLoading: isLoading && !data,
    error,
    isError,
  };
};
