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
  options: { isLoading?: boolean; isError?: boolean } = {},
): ApiStatus => {
  if (options.isLoading && !data) return "unknown";
  if (options.isError || !data) return "offline";

  const { status, db, redis } = data;

  // If database is down, consider it offline
  if (!db.alive) return "offline";

  // If redis is configured but not alive, consider it degraded
  if (redis.configured && !redis.alive) return "degraded";

  // If main status is degraded, surface degraded rather than offline
  if (status === "degraded") return "degraded";

  // If main status is not "ok", consider it offline
  if (status !== "ok") return "offline";

  // Everything looks good
  return "healthy";
};
