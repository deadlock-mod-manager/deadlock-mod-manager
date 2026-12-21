import {
  err,
  errAsync,
  ok,
  okAsync,
  Result,
  type ResultAsync,
} from "neverthrow";
import type { z } from "zod";
import {
  catalogPageSchema,
  directoryDescriptorSchema,
  listingSchema,
  releaseSchema,
  type SourceListing,
} from "./documents";
import { SourceLoadError } from "./errors";
import { getPublicDocument } from "./public-network";
import {
  expandListingTemplate,
  normalizeListing,
  resolveSourceUrl,
  validateBuilderDescriptor,
  validateDescriptor,
  validateRelease,
} from "./validation";
import type {
  LoadedCatalog,
  NormalizedDescriptor,
  NormalizedBuilder,
} from "@/types/source-directory";

/* What one check may cost the worker. */
const MAX_JSON_BYTES = 10 * 1024 * 1024;
// Every listing stays in memory until the catalog is aggregated
const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30_000;
// Checks run one at a time, so this is how long one source can hold up the rest
const CHECK_BUDGET_MS = 120_000;

/* The desktop refuses catalogs past these (`native_sources/catalog.rs`), so the directory does too. */
const MAX_PAGES = 100;
const MAX_LISTINGS = 10_000;
const MAX_CATALOG_DOCUMENTS = 1_000;
const MAX_CURSOR_LENGTH = 8192;

const parseDocument = <T extends z.ZodType>(
  body: Buffer,
  schema: T,
  url: URL,
): Result<z.output<T>, SourceLoadError> =>
  Result.fromThrowable(
    () => schema.safeParse(JSON.parse(body.toString("utf8"))),
    (error) =>
      new SourceLoadError(
        `${url.href} is not valid JSON`,
        error instanceof Error ? error : undefined,
      ),
  )().andThen((result): Result<z.output<T>, SourceLoadError> => {
    if (result.success) return ok(result.data);
    const [issue] = result.error.issues;
    const path = issue.path.map(String).join(".");
    return err(
      new SourceLoadError(
        `${url.href} does not match the directory document contract: ${path ? `${path}: ` : ""}${issue.message}`,
      ),
    );
  });

/** Reads source documents within one check's time and byte budgets. */
export class SourceReader {
  private bytes = 0;
  private readonly deadline = Date.now() + CHECK_BUDGET_MS;

  read<T extends z.ZodType>(
    url: URL,
    schema: T,
  ): ResultAsync<z.output<T>, SourceLoadError> {
    const remaining = this.deadline - Date.now();
    if (remaining <= 0) {
      return errAsync(
        new SourceLoadError(
          `Loading the source exceeded its ${CHECK_BUDGET_MS / 1000}-second budget`,
        ),
      );
    }
    return getPublicDocument(url, {
      timeoutMs: Math.min(REQUEST_TIMEOUT_MS, remaining),
      maxBytes: MAX_JSON_BYTES,
    }).andThen((body): Result<z.output<T>, SourceLoadError> => {
      this.bytes += body.length;
      if (this.bytes > MAX_TOTAL_BYTES) {
        return err(
          new SourceLoadError(
            `The catalog exceeds its ${MAX_TOTAL_BYTES / 1024 / 1024} MiB budget`,
          ),
        );
      }
      return parseDocument(body, schema, url);
    });
  }
}

export const loadDescriptor = (
  reader: SourceReader,
  descriptorUrl: URL,
): ResultAsync<NormalizedDescriptor | NormalizedBuilder, SourceLoadError> =>
  reader
    .read(descriptorUrl, directoryDescriptorSchema)
    .andThen(
      (
        descriptor,
      ): Result<NormalizedDescriptor | NormalizedBuilder, SourceLoadError> =>
        "catalog" in descriptor
          ? validateDescriptor(descriptor, descriptorUrl)
          : validateBuilderDescriptor(descriptor, descriptorUrl),
    );

const nextPageUrl = (
  page: z.output<typeof catalogPageSchema>,
  pageUrl: URL,
  initialUrl: URL,
  descriptor: NormalizedDescriptor,
): Result<URL | null, SourceLoadError> => {
  if (descriptor.catalog.kind === "static") {
    return page.nextUrl
      ? resolveSourceUrl(pageUrl, page.nextUrl, descriptor.networkOrigins.api)
      : ok(null);
  }
  if (page.nextCursor === undefined) {
    return err(
      new SourceLoadError(
        "Native API pages must explicitly terminate with nextCursor: null",
      ),
    );
  }
  if (page.nextCursor === null) return ok(null);
  if (!page.nextCursor || page.nextCursor.length > MAX_CURSOR_LENGTH) {
    return err(
      new SourceLoadError("API cursor is empty or exceeds its safety limit"),
    );
  }
  const url = new URL(initialUrl);
  url.searchParams.append("cursor", page.nextCursor);
  url.searchParams.append("limit", "100");
  return ok(url);
};

const requireRelease = (
  listing: SourceListing,
): Result<SourceListing, SourceLoadError> =>
  listing.availability === "available" && !listing.release
    ? err(
        new SourceLoadError(
          `Available listing "${listing.id}" needs an installable release`,
        ),
      )
    : ok(listing);

/** Loads the complete catalog the way a desktop enrollment does. */
export const loadCatalog = async (
  reader: SourceReader,
  descriptor: NormalizedDescriptor,
): Promise<Result<LoadedCatalog, SourceLoadError>> => {
  const { catalog, networkOrigins } = descriptor;
  const initialUrl = new URL(
    catalog.kind === "static" ? catalog.indexUrl : catalog.listUrl,
  );
  const visited = new Set<string>();
  const listings: SourceListing[] = [];
  const listingIds = new Set<string>();
  let snapshotId: string | null = null;
  let documents = 0;
  let pageUrl = initialUrl;

  const readCounted = <T extends z.ZodType>(
    url: URL,
    schema: T,
  ): ResultAsync<z.output<T>, SourceLoadError> => {
    documents++;
    if (documents > MAX_CATALOG_DOCUMENTS) {
      return errAsync(
        new SourceLoadError(
          `The catalog exceeds its ${MAX_CATALOG_DOCUMENTS}-document budget`,
        ),
      );
    }
    return reader.read(url, schema);
  };

  const withDetail = (
    listing: SourceListing,
  ): ResultAsync<SourceListing, SourceLoadError> => {
    const detailUrl =
      listing.detailUrl ??
      (catalog.kind === "api" && catalog.detailUrlTemplate
        ? expandListingTemplate(catalog.detailUrlTemplate, listing.id)
        : null);
    if (!detailUrl) return okAsync(listing);
    return resolveSourceUrl(
      pageUrl,
      detailUrl,
      networkOrigins.api,
    ).asyncAndThen((url) =>
      readCounted(url, listingSchema).andThen((detail) =>
        detail.id === listing.id
          ? normalizeListing(detail, url, networkOrigins)
          : err(
              new SourceLoadError(
                `Detail listing ID "${detail.id}" does not match its index record "${listing.id}"`,
              ),
            ),
      ),
    );
  };

  const withRelease = (
    listing: SourceListing,
  ): ResultAsync<SourceListing, SourceLoadError> => {
    if (!listing.releaseUrl) return okAsync(listing);
    if (listing.release) {
      return errAsync(
        new SourceLoadError(
          "Listing cannot embed a release and also link a release document",
        ),
      );
    }
    return resolveSourceUrl(
      pageUrl,
      listing.releaseUrl,
      networkOrigins.api,
    ).asyncAndThen((url) =>
      readCounted(url, releaseSchema)
        .andThen((release) => validateRelease(release, url, networkOrigins))
        .map((release) => ({ ...listing, release })),
    );
  };

  for (let pages = 0; pages < MAX_PAGES; pages++) {
    if (visited.has(pageUrl.href)) {
      return err(
        new SourceLoadError("Catalog pagination repeated a URL or cursor"),
      );
    }
    visited.add(pageUrl.href);
    const page = await readCounted(pageUrl, catalogPageSchema);
    if (page.isErr()) return err(page.error);
    const { items } = page.value;

    if (catalog.kind === "static") {
      if (!page.value.snapshotId) {
        return err(
          new SourceLoadError("Static catalog pages need a snapshotId"),
        );
      }
      if (snapshotId !== null && snapshotId !== page.value.snapshotId) {
        return err(
          new SourceLoadError("Static catalog pages disagree about snapshotId"),
        );
      }
      snapshotId = page.value.snapshotId;
    }
    if (listings.length + items.length > MAX_LISTINGS) {
      return err(
        new SourceLoadError(
          `The catalog exceeds the ${MAX_LISTINGS}-listing limit`,
        ),
      );
    }

    const indexedItems: SourceListing[] = [];
    for (const item of items) {
      const indexed = normalizeListing(item, pageUrl, networkOrigins);
      if (indexed.isErr()) return err(indexed.error);
      if (listingIds.has(indexed.value.id)) {
        return err(
          new SourceLoadError(
            "Listing IDs must be unique across the complete snapshot",
          ),
        );
      }
      listingIds.add(indexed.value.id);
      indexedItems.push(indexed.value);
    }

    const resolved: (SourceListing | undefined)[] = Array.from({
      length: indexedItems.length,
    });
    let nextIndex = 0;
    let firstError: SourceLoadError | null = null;
    const workerCount = Math.min(8, indexedItems.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (firstError === null) {
        const index = nextIndex++;
        if (index >= indexedItems.length) return;
        const listing = await withDetail(indexedItems[index])
          .andThen(withRelease)
          .andThen(requireRelease);
        if (listing.isErr()) {
          if (firstError === null) firstError = listing.error;
          return;
        }
        resolved[index] = listing.value;
      }
    });
    await Promise.all(workers);
    if (firstError !== null) return err(firstError);
    for (const entry of resolved) {
      if (entry) listings.push(entry);
    }

    const next = nextPageUrl(page.value, pageUrl, initialUrl, descriptor);
    if (next.isErr()) return err(next.error);
    if (!next.value) return ok({ listings, snapshotId });
    pageUrl = next.value;
  }

  return err(
    new SourceLoadError(
      `Catalog pagination exceeded its ${MAX_PAGES}-page budget`,
    ),
  );
};
