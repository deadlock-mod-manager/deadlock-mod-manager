import { queryOptions } from "@tanstack/react-query";
import { getApiHealth } from "@/lib/api-client";
import { getAuthHealth } from "@/lib/auth/health";
import {
  API_HEALTH_QUERY_KEY,
  AUTH_HEALTH_QUERY_KEY,
} from "@/lib/query-constants";

const checkedByMonitor = {
  staleTime: Number.POSITIVE_INFINITY,
  refetchOnWindowFocus: false,
  refetchOnMount: false,
  refetchOnReconnect: false,
  retry: 2,
  retryOnMount: false,
  retryDelay: 5000,
  meta: { skipGlobalErrorHandler: true },
};

export const apiHealthQuery = queryOptions({
  ...checkedByMonitor,
  queryKey: API_HEALTH_QUERY_KEY,
  queryFn: getApiHealth,
});

export const authHealthQuery = queryOptions({
  ...checkedByMonitor,
  queryKey: AUTH_HEALTH_QUERY_KEY,
  queryFn: getAuthHealth,
});
