/** SteamID64 - this = the Steam3 account id deadlock-api works with. */
export const STEAM_ID64_BASE = 76_561_197_960_265_728n;

export const toSteamId64 = (accountId: number): string =>
  (STEAM_ID64_BASE + BigInt(accountId)).toString();
