import type { Database } from "bun:sqlite";
import { tolerateWriteFailure } from "./database";

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
export const LOGIN_TTL_MS = 10 * MINUTE_MS;
const LOGIN_CODE_TTL_MS = MINUTE_MS;
const MAX_PENDING_LOGINS = 10_000;
const MAX_PENDING_LOGINS_PER_CLIENT = 10;
/** Room for many clients of one IPv6 site while one /48, which holds 65,536 /64s, cannot fill the server-wide cap. */
const MAX_PENDING_LOGINS_PER_NETWORK = 100;
const TOKEN_TTL_MS = 30 * DAY_MS;
const TOKEN_REFRESH_INTERVAL_MS = DAY_MS;
const MAX_TOKENS_PER_STEAM_ID = 10;

interface RedeemedLogin {
  challenge: string;
  steam_id: string;
}

/** Returns false once the server-wide, the network's or the client's cap on sign-ins in progress is reached. */
export const insertPendingLogin = (
  db: Database,
  state: string,
  challenge: string,
  { clientKey, networkKey }: { clientKey: string; networkKey: string },
  now: number,
): boolean =>
  db.transaction(() => {
    db.run("DELETE FROM pending_logins WHERE expires_at <= ?", [now]);
    const pending =
      db
        .query<{ count: number }, []>(
          "SELECT COUNT(*) AS count FROM pending_logins",
        )
        .get()?.count ?? 0;
    const pendingForClient =
      db
        .query<{ count: number }, [string]>(
          "SELECT COUNT(*) AS count FROM pending_logins WHERE client_key = ?",
        )
        .get(clientKey)?.count ?? 0;
    const pendingForNetwork =
      db
        .query<{ count: number }, [string]>(
          "SELECT COUNT(*) AS count FROM pending_logins WHERE network_key = ?",
        )
        .get(networkKey)?.count ?? 0;
    if (
      pending >= MAX_PENDING_LOGINS ||
      pendingForClient >= MAX_PENDING_LOGINS_PER_CLIENT ||
      pendingForNetwork >= MAX_PENDING_LOGINS_PER_NETWORK
    ) {
      return false;
    }
    db.run(
      "INSERT INTO pending_logins (state, client_key, network_key, challenge, expires_at) VALUES (?, ?, ?, ?, ?)",
      [state, clientKey, networkKey, challenge, now + LOGIN_TTL_MS],
    );
    return true;
  })();

/** True while the sign-in can still go through Steam: unexpired and not yet given a code. */
export const isAwaitingSteam = (
  db: Database,
  state: string,
  now: number,
): boolean =>
  db
    .query<{ state: string }, [string, number]>(
      "SELECT state FROM pending_logins WHERE state = ? AND expires_at > ? AND code_hash IS NULL",
    )
    .get(state, now) !== null;

/** Ends a sign-in whose callback failed, so a state embedded in a link fails once, not for every visitor. */
export const discardPendingLogin = (db: Database, state: string): void => {
  db.run("DELETE FROM pending_logins WHERE state = ? AND code_hash IS NULL", [
    state,
  ]);
};

/** False when the sign-in expired or already holds a code, so a replayed callback gets none. */
export const attachLoginCode = (
  db: Database,
  state: string,
  steamId: string,
  codeHash: string,
  now: number,
): boolean =>
  db.run(
    `UPDATE pending_logins SET steam_id = ?, code_hash = ?, expires_at = ?
     WHERE state = ? AND expires_at > ? AND code_hash IS NULL`,
    [steamId, codeHash, now + LOGIN_CODE_TTL_MS, state, now],
  ).changes === 1;

/** Deletes the sign-in holding the code before its secret is checked, so a code is presented once. */
export const redeemLoginCode = (
  db: Database,
  codeHash: string,
  now: number,
): RedeemedLogin | null =>
  db
    .query<RedeemedLogin, [string, number]>(
      "DELETE FROM pending_logins WHERE code_hash = ? AND expires_at > ? RETURNING challenge, steam_id",
    )
    .get(codeHash, now);

/** Returns the expiry; past the per-account cap the oldest tokens are revoked. */
export const insertToken = (
  db: Database,
  tokenHash: string,
  steamId: string,
  now: number,
): number => {
  const expiresAt = now + TOKEN_TTL_MS;
  db.transaction(() => {
    db.run("DELETE FROM tokens WHERE expires_at <= ?", [now]);
    db.run(
      "INSERT INTO tokens (token_hash, steam_id, created_at, last_used_at, expires_at) VALUES (?, ?, ?, ?, ?)",
      [tokenHash, steamId, now, now, expiresAt],
    );
    db.run(
      `DELETE FROM tokens WHERE token_hash IN (
         SELECT token_hash FROM tokens WHERE steam_id = ?
         ORDER BY created_at DESC, rowid DESC LIMIT -1 OFFSET ?
       )`,
      [steamId, MAX_TOKENS_PER_STEAM_ID],
    );
  })();
  return expiresAt;
};

/** Returns the token's Steam ID and slides its expiry forward, writing at most once a day. */
export const touchToken = (
  db: Database,
  tokenHash: string,
  now: number,
): string | null => {
  const token = db
    .query<{ steam_id: string; last_used_at: number }, [string, number]>(
      "SELECT steam_id, last_used_at FROM tokens WHERE token_hash = ? AND expires_at > ?",
    )
    .get(tokenHash, now);
  if (!token) return null;
  if (now - token.last_used_at >= TOKEN_REFRESH_INTERVAL_MS) {
    tolerateWriteFailure(
      () =>
        db.run(
          "UPDATE tokens SET last_used_at = ?, expires_at = ? WHERE token_hash = ?",
          [now, now + TOKEN_TTL_MS, tokenHash],
        ),
      now,
    );
  }
  return token.steam_id;
};

export const deleteToken = (db: Database, tokenHash: string): void => {
  db.run("DELETE FROM tokens WHERE token_hash = ?", [tokenHash]);
};
