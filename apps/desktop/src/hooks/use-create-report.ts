import type { CreateReportInput } from "@deadlock-mods/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import logger from "@/lib/logger";

interface CreateReportResponse {
  id: string;
  status: "success" | "error";
  error?: string;
}

export const useCreateReport = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      data: CreateReportInput,
    ): Promise<CreateReportResponse> => {
      return await invoke("create_report", { data });
    },
    onSuccess: (response, variables) => {
      if (response.status === "success") {
        queryClient.invalidateQueries({
          queryKey: ["reportCounts", variables.modId],
        });
      }
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).error("Failed to submit a report");
    },
  });
};
