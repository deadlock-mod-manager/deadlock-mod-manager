import { createHash } from "node:crypto";
import type {
  SourceDirectoryEntry,
  SourceDirectoryRepository,
} from "@deadlock-mods/database";
import { parsePublicHttpsUrl } from "@deadlock-mods/common/public-network";
import { err, ok, type Result } from "neverthrow";
import { loadCatalog, loadDescriptor, SourceReader } from "./catalog";
import { ListingRuleError, SourceLoadError } from "./errors";
import { aggregateCatalog, findListingRuleViolations } from "./listing-rules";
import { matchesDirectoryIdentity } from "./validation";
import { planCheckOutcome } from "./outcome";
import type { CheckedSource, CheckSummary } from "@/types/source-directory";

/** Fetches a candidate source, applies the listing rules and stores the outcome. */
export class SourceDirectoryChecker {
  constructor(private readonly repository: SourceDirectoryRepository) {}

  async check(entryId: string, now = new Date()): Promise<CheckSummary | null> {
    const entry = await this.repository.findById(entryId);
    if (!entry) return null;

    const result = await this.checkSource(entry);
    const outcome = planCheckOutcome(entry, result, now);
    const { state } = await this.repository.applyCheckOutcome(outcome);
    return {
      previousState: entry.state,
      state,
      ...result.match(
        ({ aggregates }) => ({
          ok: true,
          error: null,
          modCount: aggregates.modCount,
          artifacts: aggregates.artifacts.length,
        }),
        (error) => ({
          ok: false,
          error: error.reason,
          modCount: null,
          artifacts: 0,
        }),
      ),
    };
  }

  private async checkSource(
    entry: SourceDirectoryEntry,
  ): Promise<Result<CheckedSource, SourceLoadError | ListingRuleError>> {
    const descriptorUrl = parsePublicHttpsUrl(entry.descriptorUrl).mapErr(
      SourceLoadError.fromPublicNetwork,
    );
    if (descriptorUrl.isErr()) return err(descriptorUrl.error);
    const reader = new SourceReader();
    const descriptor = await loadDescriptor(reader, descriptorUrl.value);
    if (descriptor.isErr()) return err(descriptor.error);
    if (!matchesDirectoryIdentity(entry, descriptor.value)) {
      return err(
        new ListingRuleError(
          "Descriptor kind or builder ID changed. Submit a new URL for review.",
        ),
      );
    }
    const identity = await this.checkIdentity(
      entry.id,
      descriptorUrl.value.origin,
      descriptor.value.sourceId,
    );
    if (identity.isErr()) return err(identity.error);

    if (!("catalog" in descriptor.value)) {
      return ok({
        descriptor: descriptor.value,
        aggregates: {
          modCount: 0,
          contentTypes: [],
          previewImageUrls: descriptor.value.previewImageUrls,
          snapshotId: createHash("sha256")
            .update(JSON.stringify(descriptor.value))
            .digest("hex"),
          latestListingUpdate: null,
          artifacts: [],
        },
      });
    }
    const catalog = await loadCatalog(reader, descriptor.value);
    if (catalog.isErr()) return err(catalog.error);
    const violations = findListingRuleViolations(catalog.value.listings);
    if (violations.length > 0) {
      return err(new ListingRuleError(violations.join("; ")));
    }
    return ok({
      descriptor: descriptor.value,
      aggregates: aggregateCatalog(catalog.value),
    });
  }

  private async checkIdentity(
    entryId: string,
    origin: string,
    sourceId: string,
  ): Promise<Result<void, ListingRuleError>> {
    if (await this.repository.findBlock(origin, sourceId)) {
      return err(
        new ListingRuleError(
          "A moderator blocked this source from the directory",
        ),
      );
    }
    if (await this.repository.hasIdentityConflict(origin, sourceId, entryId)) {
      return err(
        new ListingRuleError(
          `Another directory entry already lists source "${sourceId}" from ${origin}`,
        ),
      );
    }
    return ok(undefined);
  }
}
