import { useQuery } from "@tanstack/react-query";
import { authStatusOf } from "@/lib/service-health-monitor";
import { authHealthQuery } from "@/lib/service-health-queries";

export const useAuthStatus = () => {
  const status = authStatusOf(useQuery(authHealthQuery));
  return { status, isAuthOnline: status === "online" };
};
