import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { runServiceHealthMonitor } from "@/lib/service-health";
import { createServiceHealthMonitor } from "@/lib/service-health-monitor";
import { isWindowVisible } from "@/lib/window-visibility";

export const useServiceHealthMonitor = (): void => {
  const queryClient = useQueryClient();

  useEffect(
    () =>
      runServiceHealthMonitor(
        createServiceHealthMonitor({ queryClient, isWindowVisible }),
      ),
    [queryClient],
  );
};
