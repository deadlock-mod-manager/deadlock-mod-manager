import { within } from "./within";

const CLEAR_TIMEOUT_MS = 3000;

type LeaveSyncServerDeps = {
  clearLoadout: (origin: string) => Promise<void>;
  clearStatus: (origin: string) => Promise<void>;
  clearMains: (origin: string) => Promise<void>;
  signOut: (origin: string) => Promise<void>;
  clearTimeoutMs?: number;
};

/** Empties the user's loadout, in-game status and main heroes on `origin` while the token still exists, then signs out of it. */
export const leaveSyncServer = async (
  origin: string,
  {
    clearLoadout,
    clearStatus,
    clearMains,
    signOut,
    clearTimeoutMs = CLEAR_TIMEOUT_MS,
  }: LeaveSyncServerDeps,
): Promise<void> => {
  try {
    await within(
      Promise.all([
        clearLoadout(origin),
        clearStatus(origin),
        clearMains(origin),
      ]),
      clearTimeoutMs,
    );
  } catch {
    // Best effort: a failing or dead server must not keep the user signed in.
  }
  await signOut(origin);
};
