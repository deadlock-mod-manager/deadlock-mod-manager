import { ProviderError } from "@deadlock-mods/common";

const STEAM_OPENID_ENDPOINT = "https://steamcommunity.com/openid/login";
const OPENID_NS = "http://specs.openid.net/auth/2.0";
const IDENTIFIER_SELECT = "http://specs.openid.net/auth/2.0/identifier_select";
const STEAM_CLAIMED_ID =
  /^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/;
const RESPONSE_NONCE =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)[\x21-\x7e]{1,64}$/;
const NONCE_MAX_AGE_MS = 5 * 60 * 1000;
const SIGNED_FIELDS = [
  "op_endpoint",
  "return_to",
  "response_nonce",
  "claimed_id",
  "identity",
];
const VERIFY_TIMEOUT_MS = 10_000;

export type OpenIdFields = Record<string, string>;

type AssertionCheck =
  | { ok: true; steamId: string }
  | { ok: false; reason: string };

export const steamReturnTo = (publicUrl: string, state: string): string =>
  `${publicUrl}/auth/steam/callback?${new URLSearchParams({ state })}`;

export const steamLoginUrl = (publicUrl: string, state: string): string =>
  `${STEAM_OPENID_ENDPOINT}?${new URLSearchParams({
    "openid.ns": OPENID_NS,
    "openid.mode": "checkid_setup",
    "openid.realm": publicUrl,
    "openid.identity": IDENTIFIER_SELECT,
    "openid.claimed_id": IDENTIFIER_SELECT,
    "openid.return_to": steamReturnTo(publicUrl, state),
  })}`;

/**
 * Runs before asking Steam: `check_authentication` only proves Steam signed the assertion, not
 * that it was issued for this sign-in, so one relayed from another site or sign-in must fail here.
 * OpenID 2.0 echoes `return_to` verbatim, which lets it be compared exactly, state included.
 */
export const checkSteamAssertion = (
  fields: Record<string, string | undefined>,
  expectedReturnTo: string,
  now: number,
): AssertionCheck => {
  if (fields["openid.ns"] !== OPENID_NS) {
    return { ok: false, reason: "openid_ns_mismatch" };
  }
  if (fields["openid.mode"] !== "id_res") {
    return { ok: false, reason: "openid_mode_mismatch" };
  }
  if (fields["openid.op_endpoint"] !== STEAM_OPENID_ENDPOINT) {
    return { ok: false, reason: "openid_op_endpoint_mismatch" };
  }
  if (fields["openid.return_to"] !== expectedReturnTo) {
    return { ok: false, reason: "openid_return_to_mismatch" };
  }

  const claimedId = fields["openid.claimed_id"];
  const steamId = claimedId?.match(STEAM_CLAIMED_ID)?.[1];
  if (!steamId || fields["openid.identity"] !== claimedId) {
    return { ok: false, reason: "openid_claimed_id_invalid" };
  }

  const signed = new Set(fields["openid.signed"]?.split(","));
  if (SIGNED_FIELDS.some((field) => !signed.has(field))) {
    return { ok: false, reason: "openid_fields_unsigned" };
  }

  const issuedAt = Date.parse(
    RESPONSE_NONCE.exec(fields["openid.response_nonce"] ?? "")?.[1] ?? "",
  );
  if (Number.isNaN(issuedAt) || Math.abs(now - issuedAt) > NONCE_MAX_AGE_MS) {
    return { ok: false, reason: "openid_nonce_invalid" };
  }

  return { ok: true, steamId };
};

const requestSteamVerdict = async (fields: OpenIdFields): Promise<string> => {
  const response = await fetch(STEAM_OPENID_ENDPOINT, {
    method: "POST",
    body: new URLSearchParams({
      ...fields,
      "openid.mode": "check_authentication",
    }),
    signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new ProviderError(`Steam answered ${response.status}`);
  }
  return response.text();
};

/** Asks Steam whether it signed these fields; throws ProviderError when Steam does not answer. */
export const verifyWithSteam = async (
  fields: OpenIdFields,
): Promise<boolean> => {
  try {
    const verdict = await requestSteamVerdict(fields);
    return verdict.split("\n").some((line) => line.trim() === "is_valid:true");
  } catch (error) {
    throw new ProviderError("Steam OpenID verification failed", error);
  }
};
