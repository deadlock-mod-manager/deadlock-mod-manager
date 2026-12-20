import {
  ACCOUNT_LINK_DONE_PAGE,
  ACCOUNT_LINK_ERROR_CODES,
  accountLinkStartInputSchema,
} from "@deadlock-mods/shared/auth";
import type { BetterAuthPlugin } from "better-auth";
import {
  APIError,
  createAuthEndpoint,
  linkSocialAccount,
  sessionMiddleware,
} from "better-auth/api";
import { generateState } from "better-auth/oauth2";
import { steamOpenIdLoginURL } from "./steam-openid";

export const accountLink = () =>
  ({
    id: "dmm-account-link",
    endpoints: {
      startAccountLink: createAuthEndpoint(
        "/dmm-link/start",
        {
          method: "POST",
          use: [sessionMiddleware],
          body: accountLinkStartInputSchema,
          metadata: { allowedMediaTypes: ["application/json"] },
        },
        async (ctx) => {
          const { provider, expectedUserId } = ctx.body;
          const { user } = ctx.context.session;

          if (user.id !== expectedUserId) {
            throw new APIError("CONFLICT", {
              message: "This browser is signed in to a different account",
              code: ACCOUNT_LINK_ERROR_CODES.wrongAccount,
            });
          }

          const accounts = await ctx.context.internalAdapter.findAccounts(
            user.id,
          );
          if (accounts.some((linked) => linked.providerId === provider)) {
            throw new APIError("CONFLICT", {
              message: "This provider is already linked to the account",
              code: ACCOUNT_LINK_ERROR_CODES.providerAlreadyLinked,
            });
          }

          const doneURL = new URL(
            ACCOUNT_LINK_DONE_PAGE,
            new URL(ctx.context.baseURL).origin,
          );
          doneURL.searchParams.set("provider", provider);
          if (provider === "steam") {
            const { state } = await generateState(
              {
                ...ctx,
                body: {
                  callbackURL: doneURL.toString(),
                  errorCallbackURL: doneURL.toString(),
                },
              },
              { link: { userId: user.id, email: user.email } },
            );
            return ctx.json({
              url: steamOpenIdLoginURL(ctx.context.baseURL, state),
            });
          }

          const requestHeaders = ctx.headers;
          if (!requestHeaders) throw new APIError("UNAUTHORIZED");
          const { headers, response } = await linkSocialAccount({
            ...ctx,
            headers: requestHeaders,
            body: {
              provider,
              callbackURL: doneURL.toString(),
              errorCallbackURL: doneURL.toString(),
              disableRedirect: true,
            },
            returnHeaders: true,
          });
          for (const cookie of headers.getSetCookie()) {
            ctx.responseHeaders.append("set-cookie", cookie);
          }
          return ctx.json({ url: response.url });
        },
      ),
    },
  }) satisfies BetterAuthPlugin;
