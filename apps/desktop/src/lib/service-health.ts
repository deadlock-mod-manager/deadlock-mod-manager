import { fetch } from "@/lib/fetch";
import type { createServiceHealthMonitor } from "@/lib/service-health-monitor";
import type { MonitoredService } from "@/types/service-health";

type ServiceHealthMonitor = ReturnType<typeof createServiceHealthMonitor>;

let runningMonitor: ServiceHealthMonitor | null = null;

/** Starts the monitor that `fetchService` and the status tooltips report to. Returns its stop function. */
export const runServiceHealthMonitor = (
  monitor: ServiceHealthMonitor,
): (() => void) => {
  runningMonitor = monitor;
  const stop = monitor.start();
  return () => {
    stop();
    runningMonitor = null;
  };
};

export const refreshServiceHealth = (service: MonitoredService): void => {
  void runningMonitor?.refresh(service);
};

/** `fetch` that also tells the service's status indicator whether it answered. */
export const fetchService = async (
  service: MonitoredService,
  ...request: Parameters<typeof fetch>
): Promise<Response> => {
  let response: Response;
  try {
    response = await fetch(...request);
  } catch (error) {
    void runningMonitor?.observe(service, false);
    throw error;
  }
  void runningMonitor?.observe(service, response.status < 500);
  return response;
};
