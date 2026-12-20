import {
  CODE_VERIFIER_STORAGE_KEY,
  DESKTOP_CLIENT_ID,
  generateCodeChallenge,
  generateCodeVerifier,
  type OIDCState,
  parseOIDCState,
  type TokenResponse,
} from "@deadlock-mods/shared/auth";
import { openUrl } from "@tauri-apps/plugin-opener";
import { AUTH_URL } from "../config";
import {
  getRuntimeBootstrap,
  runtimeServiceOrigin,
} from "../runtime-bootstrap";
import { HttpError } from "../http-error";
import { fetchService } from "../service-health";

export const authOrigin = (): string => runtimeServiceOrigin("auth", AUTH_URL);
const redirectUri = (): string => `${authOrigin()}/auth/desktop-callback`;

export { parseOIDCState, type OIDCState, type TokenResponse };

export async function initiateOIDCLogin(
  options: { prompt?: "login" } = {},
): Promise<void> {
  const codeVerifier = generateCodeVerifier();
  const codeChallenge = await generateCodeChallenge(codeVerifier);

  sessionStorage.setItem(CODE_VERIFIER_STORAGE_KEY, codeVerifier);

  const state: OIDCState = { returnTo: "/" };
  const encodedState = btoa(JSON.stringify(state));

  const params = new URLSearchParams({
    client_id: DESKTOP_CLIENT_ID,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: "openid profile email offline_access",
    state: encodedState,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  if (options.prompt) {
    params.set("prompt", options.prompt);
  }
  // The browser still holds the first instance's session, which would sign a
  // dev peer in to that same account without showing the login page.
  if ((await getRuntimeBootstrap()).mode === "devPeer") {
    params.set("prompt", "login");
  }

  const authUrl = `${authOrigin()}/api/auth/oauth2/authorize?${params}`;
  await openUrl(authUrl);
}

export async function exchangeCodeForTokens(
  code: string,
): Promise<TokenResponse> {
  const codeVerifier = sessionStorage.getItem(CODE_VERIFIER_STORAGE_KEY);

  if (!codeVerifier) {
    throw new Error("Code verifier not found. Please initiate login again.");
  }

  const tokenUrl = `${authOrigin()}/api/auth/oauth2/token`;
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri(),
    client_id: DESKTOP_CLIENT_ID,
    code_verifier: codeVerifier,
  }).toString();

  const response = await fetchService("auth", tokenUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });

  if (!response.ok) {
    sessionStorage.removeItem(CODE_VERIFIER_STORAGE_KEY);
    throw new HttpError("auth", response.status, "/api/auth/oauth2/token");
  }

  sessionStorage.removeItem(CODE_VERIFIER_STORAGE_KEY);
  return response.json() as Promise<TokenResponse>;
}

export class TokenRefreshError extends HttpError {
  constructor(status: number) {
    super("auth", status, "/api/auth/oauth2/token");
    this.name = "TokenRefreshError";
  }

  get isServerError(): boolean {
    return this.status >= 500;
  }
}

export async function refreshTokens(
  refreshToken: string,
): Promise<TokenResponse> {
  const response = await fetchService(
    "auth",
    `${authOrigin()}/api/auth/oauth2/token`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: DESKTOP_CLIENT_ID,
      }).toString(),
    },
  );

  if (!response.ok) {
    throw new TokenRefreshError(response.status);
  }

  return response.json() as Promise<TokenResponse>;
}
