import {
  SYNC_LOGIN_CALLBACK_CODE_PARAM,
  SYNC_LOGIN_CALLBACK_PATH,
  SYNC_LOGIN_CALLBACK_SERVER_PARAM,
  SYNC_LOGIN_CALLBACK_STATE_PARAM,
} from "@deadlock-mods/shared";
import type { Context, MiddlewareHandler } from "hono";
import { html } from "hono/html";
import type { HtmlEscapedString } from "hono/utils/html";
import type { ContentfulStatusCode } from "hono/utils/http-status";

export const DESKTOP_URL_SCHEME = "deadlock-mod-manager://";
const DESKTOP_CALLBACK_URL = `${DESKTOP_URL_SCHEME}${SYNC_LOGIN_CALLBACK_PATH}`;

export const pageSecurityHeaders: MiddlewareHandler = async (c, next) => {
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  c.header(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
  );
  await next();
};

export const page = (
  title: string,
  content: HtmlEscapedString | Promise<HtmlEscapedString>,
) => html`<!doctype html>
  <html lang="en">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>${title}</title>
      <style>
        body {
          margin: 0;
          min-height: 100vh;
          display: grid;
          place-items: center;
          background: #111113;
          color: #ededef;
          font:
            16px/1.5 system-ui,
            sans-serif;
        }
        main {
          width: min(24rem, calc(100% - 2rem));
          box-sizing: border-box;
          padding: 2rem;
          border: 1px solid #2e2e32;
          border-radius: 0.75rem;
          background: #18181b;
          text-align: center;
        }
        h1 {
          margin: 0 0 0.5rem;
          font-size: 1.25rem;
        }
        p {
          margin: 0.5rem 0;
          color: #a1a1aa;
          overflow-wrap: anywhere;
        }
        a {
          display: block;
          margin: 1.5rem 0 1rem;
          padding: 0.75rem 1rem;
          border-radius: 0.5rem;
          background: #ededef;
          color: #111113;
          font-weight: 600;
          text-decoration: none;
        }
        code {
          display: block;
          margin: 0.5rem 0;
          padding: 0.5rem;
          border-radius: 0.5rem;
          background: #111113;
          color: #ededef;
          font-size: 0.875rem;
          overflow-wrap: anywhere;
          user-select: all;
        }
      </style>
    </head>
    <body>
      <main>
        <h1>${title}</h1>
        ${content}
      </main>
    </body>
  </html>`;

export const signInErrorPage = (
  c: Context,
  status: ContentfulStatusCode,
  message: string,
) => c.html(page("Sign-in failed", html`<p>${message}</p>`), status);

export const signedInPage = (
  c: Context,
  publicUrl: string,
  code: string,
  state: string,
) => {
  const deepLink = `${DESKTOP_CALLBACK_URL}?${new URLSearchParams({
    [SYNC_LOGIN_CALLBACK_CODE_PARAM]: code,
    [SYNC_LOGIN_CALLBACK_STATE_PARAM]: state,
    [SYNC_LOGIN_CALLBACK_SERVER_PARAM]: publicUrl,
  })}`;
  return c.html(
    page(
      "Signed in with Steam",
      html`<p>Finish connecting Deadlock Mod Manager to ${publicUrl}.</p>
        <a href="${deepLink}">Open Deadlock Mod Manager</a>
        <p>The button works once, within a minute.</p>`,
    ),
  );
};
