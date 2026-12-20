import { oauthProvider } from "@better-auth/oauth-provider";
import { AccountRepository, db, schema } from "@deadlock-mods/database";
import { DESKTOP_CLIENT_ID, WWW_CLIENT_ID } from "@deadlock-mods/shared/auth";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { jwt } from "better-auth/plugins";
import { env } from "../env";
import { logger, wideEventContext } from "../logger";
import { withErrorReporting } from "./error-reporting";
import { oneAccountPerProvider } from "./one-account-per-provider";
import { accountLink } from "./plugins/account-link";
import { steam } from "./plugins/steam";

const accounts = new AccountRepository(db);

const errorReporting = withErrorReporting(logger, wideEventContext, [
  steam({
    steamApiKey: env.STEAM_API_KEY,
  }),
  accountLink(),
  jwt(),
  oauthProvider({
    loginPage: "/login",
    // Both first-party clients skip consent, so this page is never shown.
    consentPage: "/login",
    cachedTrustedClients: new Set([WWW_CLIENT_ID, DESKTOP_CLIENT_ID]),
    // Desktop builds refresh concurrently and can hold a rotated token for
    // longer than any short window. Reuse outside the window deletes every
    // token the user has for the client, so replay for the token's lifetime,
    // as oidcProvider kept used refresh tokens valid until they expired.
    // The API's token cleanup deletes rotated tokens after 7 days. Keep this
    // window longer than that, or a rotated token presented before its
    // deletion signs the user out everywhere.
    refreshTokenReuseInterval: 30 * 24 * 60 * 60,
    // Every refresh adds a refresh token row that stays for up to 30 days,
    // and clients refresh when the access token expires. At the 1 hour default
    // that table grows to millions of rows. Access tokens are opaque and
    // checked against the database on every request, so a longer lifetime
    // does not delay revocation.
    accessTokenExpiresIn: 24 * 60 * 60,
    customUserInfoClaims: async ({ user }) => ({
      isAdmin: user.isAdmin === true,
    }),
    rateLimit: {
      userinfo: false,
    },
  }),
]);

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
    schema,
  }),
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  user: {
    additionalFields: {
      isAdmin: {
        type: "boolean",
        required: false,
        defaultValue: false,
        input: false, // don't allow user to set isAdmin during signup
      },
    },
  },
  account: {
    accountLinking: {
      enabled: true,
      allowDifferentEmails: true,
    },
  },
  databaseHooks: {
    account: {
      create: {
        before: oneAccountPerProvider((userId) =>
          accounts.listAccountLinks(userId),
        ),
      },
    },
  },
  rateLimit: {
    customRules: {
      // The API introspects every bearer token here from shared server IPs.
      "/oauth2/userinfo": false,
    },
  },
  trustedOrigins: env.CORS_ORIGIN,
  emailAndPassword: {
    enabled: true,
  },
  advanced: {
    defaultCookieAttributes: {
      sameSite: env.NODE_ENV === "production" ? "none" : "lax",
      secure: env.NODE_ENV === "production",
      httpOnly: true,
    },
    crossSubDomainCookies:
      env.NODE_ENV === "production"
        ? {
            enabled: true,
            domain: ".deadlockmods.app",
          }
        : { enabled: false },
  },
  socialProviders: {
    github: {
      clientId: env.GITHUB_CLIENT_ID,
      clientSecret: env.GITHUB_CLIENT_SECRET,
    },
    discord: {
      clientId: env.DISCORD_CLIENT_ID,
      clientSecret: env.DISCORD_CLIENT_SECRET,
    },
  },
  ...errorReporting,
  onAPIError: {
    ...errorReporting.onAPIError,
    errorURL: env.BETTER_AUTH_URL
      ? new URL("/error", env.BETTER_AUTH_URL).toString()
      : undefined,
  },
});

export type Auth = typeof auth;
export type SteamAuth = ReturnType<typeof steam>;
