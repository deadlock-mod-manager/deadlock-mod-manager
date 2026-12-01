import {
  SYNC_JOIN_CALLBACK_PATH,
  SYNC_LOGIN_CALLBACK_CODE_PARAM,
  SYNC_LOGIN_CALLBACK_SERVER_PARAM,
} from "@deadlock-mods/shared";
import { Hono } from "hono";
import { html } from "hono/html";
import { INVITE_CODE_PATTERN } from "../secrets";
import { DESKTOP_URL_SCHEME, page, pageSecurityHeaders } from "./login-page";

/** Answers from the code's shape alone: it never reveals whether a squad or invite exists. */
export const createJoinRoutes = (publicUrl: string) =>
  new Hono().use(pageSecurityHeaders).get("/:code", (c) => {
    const code = c.req.param("code");
    if (!INVITE_CODE_PATTERN.test(code)) {
      return c.html(
        page("Page not found", html`<p>There is nothing at this address.</p>`),
        404,
      );
    }
    const deepLink = `${DESKTOP_URL_SCHEME}${SYNC_JOIN_CALLBACK_PATH}?${new URLSearchParams(
      {
        [SYNC_LOGIN_CALLBACK_SERVER_PARAM]: publicUrl,
        [SYNC_LOGIN_CALLBACK_CODE_PARAM]: code,
      },
    )}`;
    return c.html(
      page(
        "You are invited to a squad",
        html`<p>You were invited to a squad on the sync server ${publicUrl}.</p>
          <a href="${deepLink}">Open Deadlock Mod Manager</a>
          <p>
            Open Deadlock Mod Manager, go to Squads, and paste this link or the
            code
          </p>
          <code>${publicUrl}/join/${code}</code>
          <code>${code}</code>`,
      ),
    );
  });
