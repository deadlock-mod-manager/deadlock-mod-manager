import { describe, expect, it } from "bun:test";
import type { SourceDirectoryState } from "@deadlock-mods/database";
import { err, ok, type Result } from "neverthrow";
import { ListingRuleError, SourceLoadError } from "./errors";
import { planCheckOutcome } from "./outcome";
import { SOURCE_DIRECTORY_UNHEALTHY_AFTER_MS } from "@/source-directory/constants";
import type {
  CatalogAggregates,
  CheckedSource,
} from "@/types/source-directory";

type CheckResult = Result<CheckedSource, SourceLoadError | ListingRuleError>;

const now = new Date("2026-12-03T12:00:00Z");
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000);

const entry = (
  state: SourceDirectoryState,
  failingSince: Date | null = null,
  snapshotId: string | null = "snap-1",
) => ({ id: "source_dir_1", state, failingSince, snapshotId });

const loadFailure: CheckResult = err(new SourceLoadError("HTTP 503"));
const ruleFailure: CheckResult = err(new ListingRuleError("isNsfw"));

const success = (aggregates: Partial<CatalogAggregates> = {}): CheckResult =>
  ok({
    descriptor: {
      sourceId: "community",
      name: "Community",
      description: null,
      iconUrl: null,
      homepageUrl: null,
      catalog: {
        kind: "static",
        indexUrl: "https://mods.example.org/catalog.json",
      },
      networkOrigins: { api: [], downloads: [], media: [] },
    },
    aggregates: {
      modCount: 1,
      contentTypes: [],
      previewImageUrls: [],
      snapshotId: "snap-1",
      latestListingUpdate: null,
      artifacts: [],
      ...aggregates,
    },
  });

const transitions: Array<
  [SourceDirectoryState, CheckResult, SourceDirectoryState]
> = [
  ["pending", loadFailure, "rejected"],
  ["listed", ruleFailure, "rejected"],
  ["pending", success(), "listed"],
];
const untouchedOnFailure: SourceDirectoryState[] = [
  "hidden",
  "removed",
  "rejected",
];
const moderated: SourceDirectoryState[] = ["hidden", "removed"];

describe("planCheckOutcome", () => {
  it.each(transitions)("moves a %s entry to %s", (state, result, expected) => {
    expect(planCheckOutcome(entry(state), result, now).transition?.state).toBe(
      expected,
    );
  });

  it.each(untouchedOnFailure)(
    "leaves a %s entry's state alone on failure",
    (state) => {
      expect(
        planCheckOutcome(entry(state), loadFailure, now).transition,
      ).toBeNull();
    },
  );

  it.each(moderated)(
    "refreshes a %s entry's data without listing it",
    (state) => {
      const outcome = planCheckOutcome(
        entry(state),
        success({ modCount: 7 }),
        now,
      );
      expect(outcome.transition).toBeNull();
      expect(outcome.data.modCount).toBe(7);
    },
  );

  it("keeps a failing listed entry visible until 24 hours after the first failure", () => {
    const first = planCheckOutcome(entry("listed"), loadFailure, now);
    expect(first.transition).toEqual({ state: "listed", failingSince: now });

    const later = planCheckOutcome(
      entry("listed", hoursAgo(23)),
      loadFailure,
      now,
    );
    expect(later.transition).toEqual({
      state: "listed",
      failingSince: hoursAgo(23),
    });

    const failingSince = new Date(
      now.getTime() - SOURCE_DIRECTORY_UNHEALTHY_AFTER_MS,
    );
    const expired = planCheckOutcome(
      entry("listed", failingSince),
      loadFailure,
      now,
    );
    expect(expired.transition).toEqual({ state: "unhealthy", failingSince });
  });

  it("clears the failure clock when a source recovers", () => {
    const outcome = planCheckOutcome(
      entry("unhealthy", hoursAgo(30)),
      success(),
      now,
    );
    expect(outcome.transition).toEqual({ state: "listed", failingSince: null });
    expect(outcome.data.lastError).toBeNull();
  });

  it("moves lastCatalogChangeAt only when the snapshot changes", () => {
    expect(
      planCheckOutcome(entry("listed"), success(), now).data
        .lastCatalogChangeAt,
    ).toBeUndefined();
    expect(
      planCheckOutcome(entry("listed"), success({ snapshotId: "snap-2" }), now)
        .data.lastCatalogChangeAt,
    ).toEqual(now);
  });

  it("dates a first snapshot by its newest listing, never in the future", () => {
    const firstCheck = (latestListingUpdate: Date) =>
      planCheckOutcome(
        entry("pending", null, null),
        success({ latestListingUpdate }),
        now,
      ).data.lastCatalogChangeAt;
    expect(firstCheck(hoursAgo(48))).toEqual(hoursAgo(48));
    expect(firstCheck(hoursAgo(-5))).toEqual(now);
  });
});
