import { getStore } from "@tauri-apps/plugin-store";
import type { StateStorage } from "zustand/middleware";
import logger from "@/lib/logger";
import { STORE_NAME } from "../constants";

const RETRY_DELAYS_MS: readonly number[] = [50, 150, 400];
let stateStorePath = STORE_NAME;
// Persist supplies whole-state snapshots; overlapping IPC lookups can otherwise
// let an older snapshot overwrite a newer one.
let pendingWrite: Promise<void> = Promise.resolve();
// Persist also hands over a snapshot when only unpersisted fields change, such
// as download progress, so most snapshots repeat the previous one. Writing each
// repeat backs up the queue, and closing the window then saves whatever reached
// the store, which can be several state changes old.
const lastQueued = new Map<string, string>();
// A newer snapshot of the same key replaces a write that is still waiting at the
// end of the queue instead of queuing another whole-state write.
let waitingWrite: { key: string; value: string } | undefined;
// Every write is a whole-state snapshot, so only the newest one finished says
// whether the state is on disk.
let lastWriteSaved = false;

export const setStateStorePath = (path: string): void => {
  stateStorePath = path;
};

export type StorageReadyStatus = {
  ok: boolean;
  reason?: string;
};

let firstReadDone = false;
let writeGateLocked = false;
let storageReadyResolve: (status: StorageReadyStatus) => void = () => {};
let storageReadyPromise: Promise<StorageReadyStatus> =
  new Promise<StorageReadyStatus>((resolve) => {
    storageReadyResolve = resolve;
  });

// Returns the promise that resolves once the very first getItem settles.
// `ok: true` means the persisted state was loaded (or was missing entirely);
// `ok: false` means the read failed permanently and the write gate stayed
// closed for this session, so subsequent setItem calls will no-op rather than
// clobber the on-disk blob with default state.
//
// Exposed as a function so tests (and dynamic re-imports) can observe the
// current latch even after `__resetForTests()` swaps it.
export const storageReady = (): Promise<StorageReadyStatus> =>
  storageReadyPromise;

// Idempotent. Callable from bootstrap to flip the write gate manually.
export const markStorageReady = (): void => {
  if (firstReadDone || writeGateLocked) return;
  firstReadDone = true;
  storageReadyResolve({ ok: true });
};

// For a state file the backend could neither read nor move aside: the store
// opens empty, so every save would overwrite the real file with defaults.
export const lockWriteGate = (reason: string): void => {
  if (firstReadDone) return;
  writeGateLocked = true;
  storageReadyResolve({ ok: false, reason });
};

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const tryRead = async (key: string): Promise<string | null> => {
  let lastError: unknown;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      const store = await getStore(stateStorePath);
      const value = await store?.get<string>(key);
      return value ?? null;
    } catch (error) {
      lastError = error;
      const isLast = attempt === RETRY_DELAYS_MS.length;
      logger
        .withError(error)
        .withMetadata({ key, attempt, isLast })
        .warn("Persist getItem attempt failed");
      if (isLast) break;
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }
  throw lastError;
};

const storage: StateStorage = {
  getItem: async (key: string): Promise<string | null> => {
    try {
      const value = await tryRead(key);
      markStorageReady();
      return value;
    } catch (error) {
      // Permanent read failure: do NOT flip the gate. Leaving it closed means
      // subsequent setItem calls drop instead of clobbering the on-disk state
      // with whatever defaults the store has fallen back to. The app remains
      // usable in-memory; surfacing the failure is the App's responsibility
      // via the `storageReady` promise.
      const reason =
        error instanceof Error ? error.message : String(error ?? "unknown");
      storageReadyResolve({ ok: false, reason });
      logger
        .withError(error)
        .withMetadata({ key })
        .error(
          "Persist getItem failed permanently; write gate stays closed for this session",
        );
      return null;
    }
  },

  setItem: async (key: string, value: string): Promise<void> => {
    if (!firstReadDone) {
      logger
        .withMetadata({ key })
        .warn(
          "Dropping persist setItem: write gate closed (first read not complete)",
        );
      return;
    }
    if (lastQueued.get(key) === value) {
      await pendingWrite;
      return;
    }
    lastQueued.set(key, value);
    if (waitingWrite?.key === key) {
      waitingWrite.value = value;
    } else {
      const write = { key, value };
      waitingWrite = write;
      pendingWrite = pendingWrite.then(async () => {
        // Snapshots arriving from here on queue behind this write.
        if (waitingWrite === write) waitingWrite = undefined;
        try {
          const store = await getStore(stateStorePath);
          await store?.set(key, write.value);
          await store?.save();
          lastWriteSaved = store !== null;
        } catch (error) {
          lastWriteSaved = false;
          // Let the next identical snapshot retry the write.
          if (lastQueued.get(key) === write.value) lastQueued.delete(key);
          logger
            .withError(error)
            .withMetadata({ key })
            .error("Persist setItem failed");
        }
      });
    }
    await pendingWrite;
  },

  removeItem: async (key: string): Promise<void> => {
    if (!firstReadDone) {
      logger
        .withMetadata({ key })
        .warn(
          "Dropping persist removeItem: write gate closed (first read not complete)",
        );
      return;
    }
    lastQueued.delete(key);
    lastWriteSaved = false;
    // A snapshot after the deletion must not be written before it.
    waitingWrite = undefined;
    pendingWrite = pendingWrite.then(async () => {
      try {
        const store = await getStore(stateStorePath);
        await store?.delete(key);
        await store?.save();
      } catch (error) {
        logger
          .withError(error)
          .withMetadata({ key })
          .error("Persist removeItem failed");
      }
    });
    await pendingWrite;
  },
};

export default storage;

// Resolves once every queued write has reached the store, or after the timeout
// so a stuck write cannot block the app from exiting.
export const flushPendingWrites = (timeoutMs = 2000): Promise<void> =>
  Promise.race([pendingWrite, sleep(timeoutMs)]);

/**
 * Waits for every write queued so far. True only when the newest one reached
 * the state file, so the state set before this call is on disk; false when that
 * write failed, the write gate is closed, or the writes outlast `timeoutMs`.
 */
export const confirmPendingWrites = async (
  timeoutMs = 10_000,
): Promise<boolean> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const landed = await Promise.race([
      pendingWrite.then(() => true),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
    return landed && firstReadDone && !writeGateLocked && lastWriteSaved;
  } finally {
    clearTimeout(timer);
  }
};

// Test-only escape hatch. Resets module state between test cases so each test
// can exercise the write gate from a clean slate. Not exported from index.
export const __resetForTests = (): void => {
  stateStorePath = STORE_NAME;
  pendingWrite = Promise.resolve();
  lastQueued.clear();
  waitingWrite = undefined;
  lastWriteSaved = false;
  firstReadDone = false;
  writeGateLocked = false;
  storageReadyPromise = new Promise<StorageReadyStatus>((resolve) => {
    storageReadyResolve = resolve;
  });
};
