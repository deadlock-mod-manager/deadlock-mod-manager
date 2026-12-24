import { beforeEach, describe, expect, it } from "bun:test";
import { createAnalyticsClient } from "../analytics/client";
import type { AnalyticsProperties } from "../analytics/schema";
import type { DownloadableMod } from "@/types/mods";
import { onDownloadDiscarded } from "./discarded-downloads";
import { DownloadCancelledError, DownloadQueue } from "./queue";
interface PendingCommand {
  resolve: () => void;
  reject: (error: Error) => void;
}
const queues: PendingCommand[] = [];
const cancellations: PendingCommand[] = [];
const events: { name: string; properties: AnalyticsProperties }[] = [];
let nextId = 0;
/** Attempt ids in the order the queue made them. */
const attempts: string[] = [];
const analytics = createAnalyticsClient({
  getContext: () => ({
    enabled: true,
    version: "2.1.0",
    os: "linux",
    releaseChannel: "stable",
    consentEpoch: 0,
  }),
  send: (name, properties) => {
    events.push({ name, properties });
  },
  now: () => 0,
  createId: () => String(++nextId),
});

const modData = {
  id: "fixture",
  remoteId: "fixture",
  name: "Fixture",
  description: null,
  remoteUrl: "https://gamebanana.com/mods/1",
  category: "Skins",
  likes: 0,
  author: "Fixture",
  modAuthorId: null,
  downloadable: true,
  remoteAddedAt: new Date(0),
  remoteUpdatedAt: new Date(0),
  tags: [],
  images: [],
  hero: null,
  isAudio: false,
  isMap: false,
  audioUrl: null,
  downloadCount: 0,
  isNSFW: false,
  isObsolete: false,
  isBlacklisted: false,
  blacklistReason: null,
  blacklistedAt: null,
  blacklistedBy: null,
  filesUpdatedAt: null,
  metadata: null,
  dependencies: null,
  overrides: null,
  createdAt: null,
  updatedAt: null,
};

const request = (callbacks: string[], label: string): DownloadableMod => ({
  ...modData,
  downloads: [
    {
      url: "https://example.test/mod.zip",
      name: "mod.zip",
      size: 1,
      md5Checksum: null,
      createdAt: null,
      updatedAt: null,
    },
  ],
  analyticsEntryPoint: "catalog",
  onStart: () => {
    callbacks.push(`${label}:started`);
  },
  onProgress: () => {},
  onComplete: () => {
    callbacks.push(`${label}:completed`);
  },
  onError: () => {
    callbacks.push(`${label}:failed`);
  },
});
const currentAttemptId = () => attempts.at(-1) ?? null;
const completed = () =>
  queue.complete(modData.remoteId, currentAttemptId(), "fixture");
const failed = (error: string) =>
  queue.fail(modData.remoteId, currentAttemptId(), error);
const started = () => queue.start(modData.remoteId, currentAttemptId());
const outcomes = () =>
  events
    .filter((event) => event.name === "mod_download_result")
    .map((event) => event.properties.outcome);
const drain = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
let queue: DownloadQueue;
beforeEach(() => {
  queues.length = 0;
  cancellations.length = 0;
  events.length = 0;
  nextId = 0;
  attempts.length = 0;
  queue = new DownloadQueue({
    start: (properties) => analytics.start("mod_download", properties),
    queue: () =>
      new Promise<void>((resolve, reject) => {
        queues.push({ resolve, reject });
      }),
    cancel: () =>
      new Promise<void>((resolve, reject) => {
        cancellations.push({ resolve, reject });
      }),
    duplicateMessage: () => "Duplicate download",
    onQueueError: () => {},
    createAttemptId: () => {
      attempts.push(`attempt-${attempts.length + 1}`);
      return `attempt-${attempts.length}`;
    },
  });
});

describe("running downloads", () => {
  it("leaves out a paused one until it resumes", () => {
    queue.add(request([], "first"));
    expect(queue.hasRunning()).toBe(true);

    queue.pause(modData.remoteId);
    // The backend reports progress once more after the pause.
    started();
    expect(queue.hasRunning()).toBe(false);

    queue.requeue(modData.remoteId);
    expect(queue.hasRunning()).toBe(true);
  });
});

describe("download ownership", () => {
  it("rejects a duplicate without replacing the active callbacks or attempt", () => {
    const callbacks: string[] = [];
    queue.add(request(callbacks, "first"));
    queue.add({
      ...request(callbacks, "duplicate"),
      analyticsEntryPoint: "deep_link",
      profileFolder: "another-profile",
    });
    expect(queues).toHaveLength(1);
    expect(callbacks).toEqual(["duplicate:failed"]);
    queue.getMod(modData.remoteId)?.onStart();
    completed();
    expect(callbacks).toEqual([
      "duplicate:failed",
      "first:started",
      "first:completed",
    ]);
    expect(outcomes()).toEqual(["completed"]);
    expect(events[0]?.properties.entry_point).toBe("catalog");
  });
  it("does not let an old queue rejection fail a newly queued request", async () => {
    const callbacks: string[] = [];
    queue.add(request(callbacks, "first"));
    completed();
    queue.add(request(callbacks, "second"));
    queues[0]?.reject(new Error("Late queue rejection"));
    await drain();
    completed();
    expect(callbacks).toEqual(["first:completed", "second:completed"]);
    expect(outcomes()).toEqual(["completed", "completed"]);
  });
  it("clears ownership before a completion callback queues another request", () => {
    const callbacks: string[] = [];
    queue.add({
      ...request(callbacks, "first"),
      onComplete: () => {
        callbacks.push("first:completed");
        queue.add(request(callbacks, "second"));
      },
    });
    completed();
    expect(queues).toHaveLength(2);
    completed();
    expect(callbacks).toEqual(["first:completed", "second:completed"]);
    expect(outcomes()).toEqual(["completed", "completed"]);
  });
  it("does not let a delayed cancellation acknowledgement cancel the next request", async () => {
    const callbacks: string[] = [];
    queue.add(request(callbacks, "first"));
    const cancelling = queue.cancel(modData.remoteId);
    completed();
    queue.add(request(callbacks, "second"));
    cancellations[0]?.resolve();
    await cancelling;
    completed();
    expect(callbacks).toEqual(["first:completed", "second:completed"]);
    expect(outcomes()).toEqual(["completed", "completed"]);
  });
  it.each(["Download cancelled", "Download failed: Download cancelled"])(
    "settles cancellation once when the backend reports '%s' before acknowledgement",
    async (report) => {
      const errors: Error[] = [];
      queue.add({
        ...request([], "first"),
        onError: (error) => errors.push(error),
      });
      const cancelling = queue.cancel(modData.remoteId);
      failed(report);
      cancellations[0]?.resolve();
      await cancelling;
      expect(errors).toHaveLength(1);
      expect(errors[0]).toBeInstanceOf(DownloadCancelledError);
      expect(outcomes()).toEqual(["cancelled"]);
    },
  );
  it("settles a cancellation without notify quietly, whichever arrives first", async () => {
    const callbacks: string[] = [];
    let discarded = 0;
    const stopListening = onDownloadDiscarded(modData.remoteId, () => {
      discarded += 1;
    });
    queue.add(request(callbacks, "first"));
    const acknowledged = queue.cancel(modData.remoteId, false);
    cancellations[0]?.resolve();
    expect(await acknowledged).toBe(true);
    queue.add(request(callbacks, "second"));
    const cancelling = queue.cancel(modData.remoteId, false);
    failed("Download cancelled");
    cancellations[1]?.resolve();
    await cancelling;
    stopListening();
    expect(callbacks).toEqual([]);
    expect(discarded).toBe(2);
    expect(outcomes()).toEqual(["cancelled", "cancelled"]);
  });
  it("keeps a quiet cancellation quiet when the download completes or fails first", async () => {
    const callbacks: string[] = [];
    queue.add(request(callbacks, "first"));
    const completing = queue.cancel(modData.remoteId, false);
    completed();
    cancellations[0]?.reject(new Error("No active download found"));
    await expect(completing).rejects.toThrow("No active download found");
    queue.add(request(callbacks, "second"));
    const failing = queue.cancel(modData.remoteId, false);
    failed("Network error");
    cancellations[1]?.resolve();
    await failing;
    expect(callbacks).toEqual([]);
    expect(outcomes()).toEqual(["completed", "failed"]);
    expect(queue.getMod(modData.remoteId)).toBeUndefined();
  });
  it("still reports a download whose quiet cancellation failed", async () => {
    const callbacks: string[] = [];
    queue.add(request(callbacks, "first"));
    const cancelling = queue.cancel(modData.remoteId, false);
    cancellations[0]?.reject(new Error("No active download found"));
    await expect(cancelling).rejects.toThrow("No active download found");
    failed("Download cancelled");
    expect(callbacks).toEqual(["first:failed"]);
    expect(outcomes()).toEqual(["cancelled"]);
  });
  it.each([true, false])(
    "keeps callbacks quiet when an overlapping cancel rejects (notify=%s)",
    async (notify) => {
      const callbacks: string[] = [];
      queue.add(request(callbacks, "first"));
      const quiet = queue.cancel(modData.remoteId, false);
      const overlapping = queue.cancel(modData.remoteId, notify);
      cancellations[1]?.reject(new Error("Cancellation failed"));
      await expect(overlapping).rejects.toThrow("Cancellation failed");

      completed();
      cancellations[0]?.resolve();
      await quiet;
      expect(callbacks).toEqual([]);
      expect(outcomes()).toEqual(["completed"]);
    },
  );
  it("restores callbacks after every quiet cancel rejects", async () => {
    const callbacks: string[] = [];
    queue.add(request(callbacks, "first"));
    const first = queue.cancel(modData.remoteId, false);
    const second = queue.cancel(modData.remoteId, false);
    cancellations[0]?.reject(new Error("First cancellation failed"));
    await expect(first).rejects.toThrow("First cancellation failed");
    cancellations[1]?.reject(new Error("Second cancellation failed"));
    await expect(second).rejects.toThrow("Second cancellation failed");

    completed();
    expect(callbacks).toEqual(["first:completed"]);
    expect(outcomes()).toEqual(["completed"]);
  });
});

describe("download start", () => {
  it("counts a download as started only once the backend starts it", () => {
    const callbacks: string[] = [];
    queue.add(request(callbacks, "first"));
    expect(queue.isStarted(modData.remoteId)).toBe(false);
    started()?.onStart();
    expect(queue.isStarted(modData.remoteId)).toBe(true);
    expect(callbacks).toEqual(["first:started"]);
    completed();
    expect(queue.isStarted(modData.remoteId)).toBe(false);
  });
  it("waits again once resumed, until the backend runs it again", () => {
    queue.add(request([], "first"));
    started();
    queue.requeue(modData.remoteId);
    expect(queue.isStarted(modData.remoteId)).toBe(false);
    started();
    expect(queue.isStarted(modData.remoteId)).toBe(true);
  });
  it("does not carry the start over to the next request for the mod", () => {
    const callbacks: string[] = [];
    queue.add(request(callbacks, "first"));
    started();
    failed("Network error");
    queue.add(request(callbacks, "retry"));
    expect(queue.isStarted(modData.remoteId)).toBe(false);
  });
});

describe("download attempts", () => {
  it("ignores an earlier attempt's events once a retry owns the mod", async () => {
    const callbacks: string[] = [];
    queue.add(request(callbacks, "first"));
    const first = currentAttemptId();
    const cancelling = queue.cancel(modData.remoteId);
    cancellations[0]?.resolve();
    await cancelling;
    queue.add(request(callbacks, "retry"));

    expect(queue.start(modData.remoteId, first)).toBeUndefined();
    queue.complete(modData.remoteId, first, "fixture");
    queue.fail(modData.remoteId, first, "Download failed: Download cancelled");
    expect(queue.isStarted(modData.remoteId)).toBe(false);
    started()?.onStart();
    completed();

    expect(callbacks).toEqual([
      "first:failed",
      "retry:started",
      "retry:completed",
    ]);
    expect(outcomes()).toEqual(["cancelled", "completed"]);
  });
  it("leaves a download alone for events the backend sent for no window attempt", () => {
    const callbacks: string[] = [];
    queue.add(request(callbacks, "first"));
    expect(queue.start(modData.remoteId, null)).toBeUndefined();
    queue.fail(modData.remoteId, null, "Network error");
    queue.complete(modData.remoteId, null, "fixture");
    expect(
      queue.getAttempt(modData.remoteId, currentAttemptId()),
    ).toBeDefined();
    expect(callbacks).toEqual([]);
  });
  it("names each request to the backend with a new attempt", () => {
    const named: string[] = [];
    const naming = new DownloadQueue({
      start: (properties) => analytics.start("mod_download", properties),
      queue: (_mod, attemptId) => {
        named.push(attemptId);
        return Promise.resolve();
      },
      cancel: () => Promise.resolve(),
      duplicateMessage: () => "Duplicate download",
      onQueueError: () => {},
      createAttemptId: () => `attempt-${named.length + 1}`,
    });
    naming.add(request([], "first"));
    naming.complete(modData.remoteId, "attempt-1", "fixture");
    naming.add(request([], "retry"));
    expect(named).toEqual(["attempt-1", "attempt-2"]);
  });
});
