import { useQuery } from "@tanstack/react-query";
import { apiStatusOf } from "@/lib/service-health-monitor";
import { apiHealthQuery } from "@/lib/service-health-queries";

export const useApiStatus = () => ({
  status: apiStatusOf(useQuery(apiHealthQuery)),
});
