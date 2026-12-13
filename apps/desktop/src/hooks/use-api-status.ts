import { useQuery } from "@tanstack/react-query";
import { getApiHealth } from "@/lib/api-client";
import {
  REFETCH_INTERVAL_API_HEALTH,
  STALE_TIME_API,
} from "@/lib/query-constants";
import { type ApiHealthData, type ApiStatus, resolveApiStatus } from "./api-status";

export type { ApiHealthData, ApiStatus };
export { resolveApiStatus };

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
