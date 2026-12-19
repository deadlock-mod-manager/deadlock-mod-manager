export type MonitoredService = "api" | "auth";

export type ApiStatus = "healthy" | "degraded" | "offline" | "unknown";

export type AuthStatus = "online" | "offline" | "unknown";

export interface ApiHealthData {
  status: string;
  db: { alive: boolean };
  redis: { alive: boolean; configured: boolean };
  version: string;
  spec: string;
}

export interface AuthHealthData {
  status: string;
}
