import { oauthProvider } from "@better-auth/oauth-provider";
import { db, schema } from "@deadlock-mods/database";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { isAPIError } from "better-auth/api";
import { jwt } from "better-auth/plugins";
import { env } from "../env";
import { wideEventContext } from "../logger";
import { steam } from "./plugins/steam";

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
    },
  },
  rateLimit: {
    customRules: {
      // The API introspects every bearer token here from shared server IPs.
      "/oauth2/userinfo": false,
    },
  },
  onAPIError: {
    // Better Auth turns these errors into responses, so Hono's onError never sees them.
    onError(error) {
      if (!isAPIError(error) || error.statusCode >= 500) {
        wideEventContext.get()?.fail(error);
      }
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
  plugins: [
    steam({
      steamApiKey: env.STEAM_API_KEY,
      accountLinking: true,
    }),
    jwt(),
    oauthProvider({
      loginPage: "/login",
      // Both first-party clients skip consent, so this page is never shown.
      consentPage: "/login",
      cachedTrustedClients: new Set([
        "deadlockmods-www",
        "deadlockmods-desktop",
      ]),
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
  ],
});

export type Auth = typeof auth;
export type SteamAuth = ReturnType<typeof steam>;
