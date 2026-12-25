import { createHash } from "node:crypto";
import {
  db,
  PolicyRuleRepository,
  ReportRepository,
} from "@deadlock-mods/database";
import {
  REPORT_DISABLED_MOD_IDS,
  toReportDto,
  toReportWithModDto,
} from "@deadlock-mods/shared";
import { ORPCError } from "@orpc/server";
import { CACHE_TTL } from "@/lib/constants";
import { logger, wideEventContext } from "@/lib/logger";
import { cache } from "@/lib/redis";
import {
  fetchGameBananaSubmissionSnapshot,
  gameBananaIdentitySlug,
  parseGameBananaSlug,
} from "@/services/gamebanana-submission";
import { resolveLegacyModId } from "@/services/legacy-client-compat";
import { createRateLimitMiddleware, publicProcedure } from "../../lib/orpc";
import { checkRateLimit } from "../../lib/rate-limiter";
import {
  CreateReportInputSchema,
  CreateReportResponseSchema,
  GetRecentReportsInputSchema,
  GetReportCountsInputSchema,
  GetReportsByModInputSchema,
  ReportCountsResponseSchema,
  ReportResponseSchema,
  ReportWithModResponseSchema,
} from "../../validation/reports";

const reportRepository = new ReportRepository(db);
const policyRepository = new PolicyRuleRepository(db);

const reportRateLimit = createRateLimitMiddleware({
  maxRequests: 20,
  windowSeconds: 60 * 60,
});
// Hardware IDs are client-supplied and reports never expire, so this is what
// keeps one address from reaching the desktop's stale-mod threshold alone.
const REPORTS_PER_CLIENT_AND_MOD = {
  maxRequests: 2,
  windowSeconds: 30 * 24 * 60 * 60,
};

const clientModReportKey = (clientIp: string, slug: string) =>
  `reports:create:${createHash("sha256").update(`${clientIp}:${slug}`).digest("hex")}`;

const requireIdentity = async (modId: string) => {
  const identity =
    parseGameBananaSlug(modId) ??
    // Legacy desktop compatibility: remove with the catalog retirement (#715).
    (await resolveLegacyModId(modId));
  if (!identity) {
    throw new ORPCError("BAD_REQUEST", {
      message: "Invalid GameBanana submission ID",
    });
  }
  return identity;
};

export const reportsRouter = {
  createReport: publicProcedure
    .use(reportRateLimit)
    .route({ method: "POST", path: "/v2/reports" })
    .input(CreateReportInputSchema)
    .output(CreateReportResponseSchema)
    .handler(async ({ input, context }) => {
      const wide = wideEventContext.get();
      wide?.merge({
        router: "reports",
        modId: input.modId,
      });

      try {
        const identity = await requireIdentity(input.modId);
        if (input.reporterHardwareId) {
          const existingReport =
            await reportRepository.findByIdentityAndReporter(
              identity,
              input.reporterHardwareId,
            );
          if (existingReport) {
            wide?.merge({
              existingReportId: existingReport.id,
              outcomeReason: "duplicate_report",
            });
            return {
              id: existingReport.id,
              status: "error" as const,
              error: "You have already reported this mod",
            };
          }
        }

        const submission = await fetchGameBananaSubmissionSnapshot(identity);
        if (!submission) {
          wide?.set("outcomeReason", "mod_not_found");
          throw new ORPCError("NOT_FOUND", {
            message: "Mod not found",
          });
        }

        const blockingRules = await Promise.all(
          (
            ["hidden", "blacklisted", "takedown", "emergency_disable"] as const
          ).map((kind) => policyRepository.find(identity, kind)),
        );
        if (
          submission.isMap ||
          REPORT_DISABLED_MOD_IDS.has(submission.slug) ||
          blockingRules.some(Boolean)
        ) {
          wide?.merge({
            remoteId: submission.slug,
            outcomeReason: submission.isMap
              ? "reports_disabled_for_maps"
              : "reports_disabled",
          });
          return {
            id: "",
            status: "error" as const,
            error: "Reports are disabled for this mod",
          };
        }

        const clientLimit = await checkRateLimit(
          clientModReportKey(context.clientIp, submission.slug),
          REPORTS_PER_CLIENT_AND_MOD,
        );
        if (!clientLimit.allowed) {
          wide?.set("outcomeReason", "client_report_limit");
          return {
            id: "",
            status: "error" as const,
            error: "This mod was already reported from your network",
          };
        }

        const report = await reportRepository.create({
          ...identity,
          modName: submission.name,
          modAuthor: submission.author,
          reporterHardwareId: input.reporterHardwareId,
        });
        if (!report) {
          wide?.set("outcomeReason", "duplicate_report");
          return {
            id: "",
            status: "error" as const,
            error: "You have already reported this mod",
          };
        }

        wide?.merge({
          reportId: report.id,
          modName: submission.name,
        });

        return {
          id: report.id,
          status: "success" as const,
        };
      } catch (error) {
        if (error instanceof ORPCError) {
          throw error;
        }

        wide?.set("outcomeReason", "create_failed");
        wide?.fail(error);

        return {
          id: "",
          status: "error" as const,
          error: "Failed to submit report. Please try again.",
        };
      }
    }),

  getReportsByMod: publicProcedure
    .route({ method: "GET", path: "/v2/reports/mod/{modId}" })
    .input(GetReportsByModInputSchema)
    .output(ReportResponseSchema.array())
    .handler(async ({ input }) => {
      try {
        const identity = await requireIdentity(input.modId);
        return await cache.wrap(
          `reports:mod:${gameBananaIdentitySlug(identity)}`,
          async () => {
            const reports = await reportRepository.findByIdentity(identity);
            return reports.map(toReportDto);
          },
          CACHE_TTL.REPORT_COUNTS,
        );
      } catch (error) {
        if (error instanceof ORPCError) {
          throw error;
        }
        logger
          .withError(error)
          .withMetadata({ modId: input.modId })
          .error("Failed to fetch reports for mod");
        throw new ORPCError("INTERNAL_SERVER_ERROR", {
          message: "Failed to fetch reports",
        });
      }
    }),

  getReportCounts: publicProcedure
    .route({ method: "GET", path: "/v2/reports/mod/{modId}/counts" })
    .input(GetReportCountsInputSchema)
    .output(ReportCountsResponseSchema)
    .handler(async ({ input }) => {
      try {
        const identity = await requireIdentity(input.modId);
        return await cache.wrap(
          `reports:counts:${gameBananaIdentitySlug(identity)}`,
          async () => {
            const total = await reportRepository.getReportCount(identity);
            return { total, verified: 0, unverified: 0, dismissed: 0 };
          },
          CACHE_TTL.REPORT_COUNTS,
        );
      } catch (error) {
        if (error instanceof ORPCError) {
          throw error;
        }
        logger
          .withError(error)
          .withMetadata({ modId: input.modId })
          .error("Failed to fetch report counts for mod");
        throw new ORPCError("INTERNAL_SERVER_ERROR", {
          message: "Failed to fetch report counts",
        });
      }
    }),

  getRecentReports: publicProcedure
    .route({ method: "GET", path: "/v2/reports/recent" })
    .input(GetRecentReportsInputSchema)
    .output(ReportWithModResponseSchema.array())
    .handler(async ({ input }) => {
      try {
        return await cache.wrap(
          `reports:recent:${input.limit}`,
          async () => {
            const reports = await reportRepository.getRecentReports(
              input.limit,
            );
            return reports.map(toReportWithModDto);
          },
          CACHE_TTL.REPORT_COUNTS,
        );
      } catch (error) {
        logger
          .withError(error)
          .withMetadata({ limit: input.limit })
          .error("Failed to fetch recent reports");
        throw new ORPCError("INTERNAL_SERVER_ERROR", {
          message: "Failed to fetch recent reports",
        });
      }
    }),
};
