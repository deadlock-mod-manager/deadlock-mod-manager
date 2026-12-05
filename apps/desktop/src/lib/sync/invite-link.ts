import { joinSquadInputSchema } from "@deadlock-mods/shared";
import { parseSyncServerUrl } from "./server-url";

export type InviteTarget = { origin: string; code: string | null };

const JOIN_PATH = /^\/join\/([\w-]+)\/?$/;

/** A sync server address, or an invite link `<server>/join/<code>` with the same rules for the server. */
export const parseInviteInput = (input: string): InviteTarget | null => {
  const origin = parseSyncServerUrl(input);
  if (origin !== null) return { origin, code: null };

  const trimmed = input.trim();
  if (/[?#]/.test(trimmed)) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  // `url.origin` drops credentials, so they are refused before it is checked.
  if (url.username || url.password) return null;
  const linkOrigin = parseSyncServerUrl(url.origin);
  const code = JOIN_PATH.exec(url.pathname)?.[1];
  if (linkOrigin === null || code === undefined) return null;
  return joinSquadInputSchema.safeParse({ code }).success
    ? { origin: linkOrigin, code }
    : null;
};
