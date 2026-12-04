import { createHash } from "node:crypto";
import {
  SourceDirectoryAcceptedResponseSchema,
  type SourceDirectoryEntryDto,
  SourceDirectoryListResponseSchema,
  SourceDirectoryPingInputSchema,
  SourceDirectoryReportInputSchema,
  SourceDirectoryReportResponseSchema,
  SourceDirectorySuggestInputSchema,
} from "@deadlock-mods/shared";
import { parsePublicHttpsUrl } from "@deadlock-mods/common/public-network";
import { ORPCError } from "@orpc/server";
import { CACHE_TTL } from "@/lib/constants";
import { wideEventContext } from "@/lib/logger";
import { createRateLimitMiddleware, publicProcedure } from "@/lib/orpc";
import { checkRateLimit } from "@/lib/rate-limiter";
import { cache } from "@/lib/redis";
import {
  SOURCE_DIRECTORY_LIST_CACHE_KEY,
  SOURCE_DIRECTORY_REPORT_THRESHOLD,
} from "@/source-directory/constants";
import { enqueueSourceDirectoryCheck } from "@/source-directory/queue";
import { sourceDirectoryRepository } from "@/source-directory/repository";

const suggestRateLimit = createRateLimitMiddleware({
  maxRequests: 30,
  windowSeconds: 60 * 60,
});
const pingRateLimit = createRateLimitMiddleware({
  maxRequests: 20,
  windowSeconds: 60 * 60,
});
const reportRateLimit = createRateLimitMiddleware({
  maxRequests: 20,
  windowSeconds: 60 * 60,
});
const PING_PER_URL = { maxRequests: 4, windowSeconds: 60 * 60 };

const requirePublicDescriptorUrl = (value: string): URL => {
  const url = parsePublicHttpsUrl(value);
  if (url.isErr()) {
    throw new ORPCError("BAD_REQUEST", { message: url.error.reason });
  }
  return url.value;
};

export const sourceDirectoryRouter = {
  listSourceDirectory: publicProcedure
    .route({
      method: "GET",
      path: "/v2/source-directory",
      summary: "Mod source directory",
      description:
        "Community mod sources that passed the directory's listing rules. Aggregates only; clients fetch listings from each publisher.",
    })
    .output(SourceDirectoryListResponseSchema)
    .handler(async ({ context }) => {
      context.resHeaders?.set("Cache-Control", "public, max-age=300");
      return await cache.wrap(
        SOURCE_DIRECTORY_LIST_CACHE_KEY,
        async () => {
          const listed = await sourceDirectoryRepository.listListed();
          const entries = listed.flatMap((entry): SourceDirectoryEntryDto[] =>
            entry.sourceId && entry.name
              ? [
                  {
                    id: entry.id,
                    descriptorUrl: entry.descriptorUrl,
                    origin: entry.origin,
                    sourceId: entry.sourceId,
                    name: entry.name,
                    description: entry.description,
                    iconUrl: entry.iconUrl,
                    homepageUrl: entry.homepageUrl,
                    modCount: entry.modCount,
                    contentTypes: entry.contentTypes,
                    previewImageUrls: entry.previewImageUrls,
                    lastCatalogChangeAt:
                      entry.lastCatalogChangeAt?.toISOString() ?? null,
                    addCount: entry.addCount,
                    reviewState: entry.reviewState,
                  },
                ]
              : [],
          );
          return { entries };
        },
        CACHE_TTL.SOURCE_DIRECTORY,
      );
    }),

  suggestSourceDirectoryEntry: publicProcedure
    .use(suggestRateLimit)
    .route({
      method: "POST",
      path: "/v2/source-directory/suggestions",
      summary: "Suggest a mod source",
    })
    .input(SourceDirectorySuggestInputSchema)
    .output(SourceDirectoryAcceptedResponseSchema)
    .handler(async ({ input }) => {
      const url = requirePublicDescriptorUrl(input.descriptorUrl);
      const { entry, created } = await sourceDirectoryRepository.findOrCreate({
        descriptorUrl: url.href,
        origin: url.origin,
        submittedVia: "desktop",
      });
      const counted = await sourceDirectoryRepository.addSuggestion(
        entry.id,
        input.installId,
      );
      if (created || entry.state === "pending") {
        await enqueueSourceDirectoryCheck(entry.id);
      }
      wideEventContext.get()?.merge({
        router: "source-directory",
        entryId: entry.id,
        entryState: entry.state,
        created,
        counted,
      });
      return { status: "accepted" };
    }),

  pingSourceDirectory: publicProcedure
    .use(pingRateLimit)
    .route({
      method: "POST",
      path: "/v2/source-directory/ping",
      summary: "Submit or re-check a mod source",
      description:
        "Unauthenticated. Submits an unknown descriptor URL or queues a re-check of a known one. Rate-limited per URL and per IP.",
    })
    .input(SourceDirectoryPingInputSchema)
    .output(SourceDirectoryAcceptedResponseSchema)
    .handler(async ({ input, context }) => {
      const url = requirePublicDescriptorUrl(input.descriptorUrl);
      const urlLimit = await checkRateLimit(
        `source-directory:ping:${createHash("sha256").update(url.href).digest("hex")}`,
        PING_PER_URL,
      );
      if (!urlLimit.allowed) {
        context.resHeaders?.set(
          "Retry-After",
          String(urlLimit.retryAfterSeconds),
        );
        throw new ORPCError("TOO_MANY_REQUESTS", {
          message: `This source was pinged recently. Try again in ${urlLimit.retryAfterSeconds} seconds`,
        });
      }

      const { entry, created } = await sourceDirectoryRepository.findOrCreate({
        descriptorUrl: url.href,
        origin: url.origin,
        submittedVia: "ping",
      });
      const queued = entry.state !== "removed";
      if (queued) {
        await enqueueSourceDirectoryCheck(entry.id);
      }
      wideEventContext.get()?.merge({
        router: "source-directory",
        entryId: entry.id,
        entryState: entry.state,
        created,
        queued,
      });
      return { status: "accepted" };
    }),

  reportSourceDirectoryEntry: publicProcedure
    .use(reportRateLimit)
    .route({
      method: "POST",
      path: "/v2/source-directory/reports",
      summary: "Report a mod source",
    })
    .input(SourceDirectoryReportInputSchema)
    .output(SourceDirectoryReportResponseSchema)
    .handler(async ({ input }) => {
      const wide = wideEventContext.get();
      wide?.merge({ router: "source-directory", entryId: input.entryId });

      const result = await sourceDirectoryRepository.recordReport(
        {
          entryId: input.entryId,
          installId: input.installId,
          reason: input.reason ?? null,
        },
        SOURCE_DIRECTORY_REPORT_THRESHOLD,
      );
      if (!result) {
        throw new ORPCError("NOT_FOUND", { message: "Source not found" });
      }
      wide?.merge({ ...result });
      if (result.status === "duplicate") {
        wide?.set("outcomeReason", "duplicate_report");
      }
      return { status: result.status };
    }),
};
