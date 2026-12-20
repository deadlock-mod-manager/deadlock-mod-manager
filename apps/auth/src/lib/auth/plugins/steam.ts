import { betterFetch } from "@better-fetch/fetch";
import { ACCOUNT_LINK_ERROR_CODES } from "@deadlock-mods/shared/auth";
import type { BetterAuthPlugin, User } from "better-auth";
import { createAuthEndpoint, getSessionFromCtx } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { generateState, parseState } from "better-auth/oauth2";
import { z } from "zod";
import { wildcardMatch } from "../utils";
import {
  checkSteamAssertion,
  NonceStore,
  STEAM_CALLBACK_PATH,
  signedQueryMatches,
  steamOpenIdLoginURL,
} from "./steam-openid";

const STEAM_BASE_URL = "https://api.steampowered.com/";

export interface SteamAuthPluginOptions {
  steamApiKey: string;
}

export type SteamProfile = {
  steamid: string;
  communityvisibilitystate: number;
  profilestate: number;
  personaname: string;
  profileurl: string;
  avatar: string;
  avatarmedium: string;
  avatarfull: string;
  avatarhash: string;
  lastlogoff: number;
  personastate: number;
  realname: string;
  primaryclanid: string;
  timecreated: number;
  personastateflags: number;
  loccountrycode: string;
  locstatecode: string;
};

export interface SteamAuthPluginOptions {
  /**
   * Your Steam API key.
   *
   * Register a key here:
   * https://steamcommunity.com/dev/apikey
   */
  steamApiKey: string;
  /**
   * A function to map the Steam profile to a user.
   *
   * @param profile The Steam profile.
   * @returns The Better Auth user.
   */
  mapProfileToUser?: (
    profile: SteamProfile & { email: string },
  ) => Promise<Omit<Partial<User>, "id" | "createdAt" | "updatedAt">>;
  /**
   * Whether to disable implicit sign up. If true, the user will be redirected to the error callback URL if the user is not found.
   * Read more here:
   * https://better-auth.com/docs/concepts/oauth#other-provider-configurations
   */
  disableImplicitSignUp?: boolean;
}

const seenNonces = new NonceStore();

const withError = (url: string, error: string) => {
  const target = new URL(url);
  target.searchParams.set("error", error);
  return target.toString();
};

export const steam = (config: SteamAuthPluginOptions) =>
  ({
    id: "steam",
    endpoints: {
      signInWithSteam: createAuthEndpoint(
        "/sign-in/steam",
        {
          method: "POST",
          metadata: {
            openapi: {
              description: "Sign in with Steam using OpenID",
              responses: {
                "200": {
                  description: "Success",
                  content: {
                    "application/json": {
                      schema: {
                        type: "object",
                        properties: {
                          url: { type: "string" },
                          redirect: { type: "boolean" },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          body: z.object({
            email: z
              .string()
              .meta({ description: "The email to use for the user" }),
            errorCallbackURL: z
              .string()
              .meta({
                description: "The URL to redirect to if an error occurs",
              })
              .optional(),
            callbackURL: z
              .string()
              .meta({
                description:
                  "The URL to redirect to after the user is signed in",
              })
              .optional(),
            newUserCallbackURL: z
              .string()
              .meta({
                description: "The URL to redirect to if the user is new",
              })
              .optional(),
            disableRedirect: z
              .boolean()
              .meta({ description: "Whether to disable redirect" })
              .optional(),
            requestSignUp: z
              .boolean()
              .meta({
                description:
                  "Whether to sign up the user if disableImplicitSignUp is enabled",
              })
              .optional(),
          }),
        },
        async (ctx) => {
          const frontendOrigin = new URL(
            ctx.request?.url || ctx.context.baseURL,
          ).origin;
          const absolute = (url: string | undefined) =>
            url ? new URL(url, frontendOrigin).toString() : undefined;

          const { state } = await generateState(
            {
              ...ctx,
              body: {
                callbackURL: absolute(ctx.body.callbackURL ?? "/"),
                errorCallbackURL: absolute(ctx.body.errorCallbackURL),
                newUserCallbackURL: absolute(ctx.body.newUserCallbackURL),
                requestSignUp: ctx.body.requestSignUp,
              },
            },
            { additionalData: { steamEmail: ctx.body.email } },
          );

          return ctx.json({
            url: steamOpenIdLoginURL(ctx.context.baseURL, state),
            redirect: !ctx.body.disableRedirect,
          });
        },
      ),

      steamCallback: createAuthEndpoint(
        STEAM_CALLBACK_PATH,
        {
          method: "GET",
          query: z.object({
            state: z
              .string()
              .meta({ description: "The state bound to this sign-in or link" })
              .optional(),
            "openid.ns": z
              .string()
              .meta({
                description: "The namespace of the OpenID request",
              })
              .optional()
              .default("http://specs.openid.net/auth/2.0"),
            "openid.mode": z
              .string()
              .meta({
                description: "The mode of the OpenID request",
              })
              .optional()
              .default("id_res"),
            "openid.op_endpoint": z
              .string()
              .meta({
                description: "The OP endpoint of the OpenID request",
              })
              .optional()
              .default("https://steamcommunity.com/openid/login"),
            "openid.claimed_id": z
              .string()
              .meta({
                description: "The claimed ID of the OpenID request",
              })
              .optional(),
            "openid.identity": z
              .string()
              .meta({
                description: "The identity of the OpenID request",
              })
              .optional(),
            "openid.return_to": z
              .string()
              .meta({
                description: "The return to of the OpenID request",
              })
              .optional(),
            "openid.response_nonce": z
              .string()
              .meta({
                description: "The response nonce of the OpenID request",
              })
              .optional(),
            "openid.assoc_handle": z
              .string()
              .meta({
                description: "The assoc handle of the OpenID request",
              })
              .optional(),
            "openid.signed": z
              .string()
              .meta({
                description: "The signed of the OpenID request",
              })
              .optional(),
            "openid.sig": z
              .string()
              .meta({
                description: "The sig of the OpenID request",
              })
              .optional(),
          }),
          metadata: {
            client: false,
          },
        },
        async (ctx) => {
          const state = await parseState(ctx);
          const defaultErrorURL =
            ctx.context.options.onAPIError?.errorURL ??
            `${ctx.context.baseURL}/error`;
          const callbackURL = state.callbackURL;
          const errorURL = state.errorURL ?? defaultErrorURL;
          const newUserURL = state.newUserURL ?? callbackURL;
          const steamEmail = z.string().safeParse(state.steamEmail).data;

          if (!ctx.request) {
            throw ctx.redirect(
              withError(defaultErrorURL, "missing_request_url"),
            );
          }

          const trustedOrigins: string[] = (
            typeof ctx.context.options.trustedOrigins === "function"
              ? await ctx.context.options.trustedOrigins(ctx.request)
              : ctx.context.options.trustedOrigins || []
          ).filter((origin): origin is string => typeof origin === "string");
          const isMatch = wildcardMatch(trustedOrigins, { separator: "." });
          const redirectTargets: [url: string, reason: string][] = [
            [callbackURL, "callback_url_not_trusted"],
            [newUserURL, "new_user_callback_url_not_trusted"],
            [errorURL, "error_callback_url_not_trusted"],
          ];
          for (const [url, reason] of redirectTargets) {
            if (!isMatch(new URL(url).origin)) {
              ctx.context.logger.error(
                "Steam callback URL not in trusted origins",
                { url, reason, trustedOrigins },
              );
              throw ctx.redirect(withError(defaultErrorURL, reason));
            }
          }

          const { state: _state, ...params } = ctx.query;
          const assertion = checkSteamAssertion(
            params,
            `${ctx.context.baseURL}${STEAM_CALLBACK_PATH}`,
            seenNonces,
          );
          if (!assertion.ok) {
            ctx.context.logger.error("Steam OpenID assertion rejected", {
              reason: assertion.reason,
              return_to: params["openid.return_to"],
              claimed_id: params["openid.claimed_id"],
            });
            throw ctx.redirect(withError(errorURL, assertion.reason));
          }
          if (
            !signedQueryMatches(params["openid.return_to"] ?? "", ctx.query)
          ) {
            ctx.context.logger.error(
              "Steam callback query differs from signed return_to",
              { return_to: params["openid.return_to"] },
            );
            throw ctx.redirect(withError(errorURL, "openid_query_mismatch"));
          }

          params["openid.mode"] = "check_authentication";

          const verifyRes = await betterFetch<string>(
            `https://steamcommunity.com/openid/login?${new URLSearchParams(
              params,
            ).toString()}`,
            {
              method: "POST",
            },
          );

          if (verifyRes.error) {
            ctx.context.logger.error("Steam OpenID validation request failed", {
              error: verifyRes.error,
              return_to: params["openid.return_to"],
              claimed_id: params["openid.claimed_id"],
            });
            throw ctx.redirect(
              withError(errorURL, "steam_openid_validation_failed"),
            );
          }
          if (!verifyRes.data.includes("is_valid:true")) {
            ctx.context.logger.error("Steam OpenID validation failed", {
              response: verifyRes.data,
              return_to: params["openid.return_to"],
              claimed_id: params["openid.claimed_id"],
            });
            throw ctx.redirect(
              withError(errorURL, "steam_openid_validation_failed"),
            );
          }

          seenNonces.record(assertion.nonce);
          const steamId = assertion.steamId;

          if (state.link) {
            const userId = state.link.userId;
            const session = await getSessionFromCtx(ctx);
            if (session?.user.id !== userId) {
              throw ctx.redirect(
                withError(errorURL, ACCOUNT_LINK_ERROR_CODES.sessionEnded),
              );
            }
            const steamKey = { providerId: "steam", accountId: steamId };
            const redirectForOwner = async () => {
              const owner =
                await ctx.context.internalAdapter.findAccountByKey(steamKey);
              if (!owner) return undefined;
              return owner.userId === userId
                ? callbackURL
                : withError(
                    errorURL,
                    ACCOUNT_LINK_ERROR_CODES.accountLinkedToOtherUser,
                  );
            };

            const ownerRedirect = await redirectForOwner();
            if (ownerRedirect) throw ctx.redirect(ownerRedirect);

            const userAccounts =
              await ctx.context.internalAdapter.findAccounts(userId);
            if (userAccounts.some((linked) => linked.providerId === "steam")) {
              throw ctx.redirect(
                withError(
                  errorURL,
                  ACCOUNT_LINK_ERROR_CODES.providerAlreadyLinked,
                ),
              );
            }

            const created = await ctx.context.internalAdapter
              .createAccount({ ...steamKey, userId })
              .catch(async (error) => {
                ctx.context.logger.error("Steam account link insert failed", {
                  error,
                  userId,
                  steamId,
                });
                throw ctx.redirect(
                  (await redirectForOwner()) ??
                    withError(errorURL, "account_creation_failed"),
                );
              });
            if (!created) {
              throw ctx.redirect(
                withError(
                  errorURL,
                  ACCOUNT_LINK_ERROR_CODES.providerAlreadyLinked,
                ),
              );
            }
            throw ctx.redirect(callbackURL);
          }

          const profileRes = await betterFetch<{
            response: { players: SteamProfile[] };
          }>(
            new URL(
              `ISteamUser/GetPlayerSummaries/v0002/?key=${config.steamApiKey}&steamids=${steamId}`,
              STEAM_BASE_URL,
            ).toString(),
          );

          if (profileRes.error) {
            ctx.context.logger.error(
              `An error occurred while fetching the Steam profile:`,
              profileRes.error,
            );
            throw ctx.redirect(
              withError(errorURL, "steam_profile_fetch_failed"),
            );
          }

          const profile = profileRes.data.response.players[0];

          if (!profile) {
            throw ctx.redirect(withError(errorURL, "steam_profile_not_found"));
          }

          if (!steamEmail) {
            ctx.context.logger.error(
              `Email is required for sign in with steam`,
            );
            throw ctx.redirect(withError(errorURL, "email_required"));
          }

          const isValidEmail = z.string().email().safeParse(steamEmail);

          // If no email, throw. We need this since Steam OAuth doesn't provide an email.
          if (!isValidEmail.success) {
            ctx.context.logger.error(
              `Invalid email during sign in with steam:`,
              isValidEmail.error,
            );
            throw ctx.redirect(withError(errorURL, "invalid_email"));
          }

          let account = await ctx.context.internalAdapter.findAccountByKey({
            providerId: "steam",
            accountId: steamId,
          });
          let user: User | null = null;
          let isNewUser = false;

          if (
            !account &&
            (typeof config.disableImplicitSignUp === "boolean"
              ? config.disableImplicitSignUp && state.requestSignUp === true
              : true)
          ) {
            isNewUser = true;
            const userDetails = await config.mapProfileToUser?.({
              ...profile,
              email: steamEmail,
            });

            // The email is typed by the user and unverified, so never link
            // this Steam ID to the account that already owns it.
            const existingUser =
              await ctx.context.internalAdapter.findUserByEmail(
                userDetails?.email || steamEmail,
              );
            if (existingUser) {
              throw ctx.redirect(withError(errorURL, "email_in_use"));
            }

            user = await ctx.context.internalAdapter.createUser(
              {
                ...userDetails,
                name: userDetails?.name || profile.personaname || "Unknown",
                email: userDetails?.email || steamEmail,
                emailVerified: userDetails?.emailVerified || false,
                image: userDetails?.image || profile.avatarfull || "",
              },
              { method: "oauth", oauth: { providerId: "steam", profile } },
            );
            if (!user) {
              ctx.context.logger.error(
                `An error occurred while creating the user during sign in with steam:`,
                userDetails,
              );
              throw ctx.redirect(withError(errorURL, "user_creation_failed"));
            }
            account = await ctx.context.internalAdapter.createAccount({
              accountId: steamId,
              providerId: "steam",
              userId: user.id,
            });
            if (!account) {
              ctx.context.logger.error(
                `An error occurred while creating the account during sign in with steam:`,
                userDetails,
              );
              throw ctx.redirect(
                withError(errorURL, "account_creation_failed"),
              );
            }
          } else if (account) {
            user = await ctx.context.internalAdapter.findUserById(
              account.userId,
            );
            if (!user) {
              ctx.context.logger.error(
                `An error occurred while finding the user during sign in with steam:`,
                account,
              );
              throw ctx.redirect(withError(errorURL, "user_not_found"));
            }
          } else {
            throw ctx.redirect(withError(errorURL, "account_not_found"));
          }

          const session = await ctx.context.internalAdapter.createSession(
            user.id,
            false,
          );

          await setSessionCookie(ctx, {
            session,
            user,
          });

          throw ctx.redirect(isNewUser ? newUserURL : callbackURL);
        },
      ),
    },
  }) satisfies BetterAuthPlugin;
