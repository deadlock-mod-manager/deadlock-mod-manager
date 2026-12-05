import { isIPv6 } from "node:net";
import { ValidationError } from "@deadlock-mods/common";
import type { Context, Next } from "hono";
import { getConnInfo } from "hono/bun";
import { z } from "zod";
import { UnsupportedMediaTypeError } from "./errors";

export interface AppEnv {
  Variables: { steamId: string };
}

/** Refuses a body a cross-site form can send without a CORS preflight, such as text/plain. */
export const requireJsonContentType = async (c: Context, next: Next) => {
  const type = c.req.header("content-type")?.split(";")[0]?.trim();
  if (c.req.method === "POST" && type?.toLowerCase() !== "application/json") {
    throw new UnsupportedMediaTypeError("Send application/json");
  }
  await next();
};

export const parseJsonBody = async <T extends z.ZodType>(
  c: Context,
  schema: T,
): Promise<z.output<T>> => {
  const result = schema.safeParse(await c.req.json().catch(() => null));
  if (!result.success) throw new ValidationError(z.prettifyError(result.error));
  return result.data;
};

const IPV4_MAPPED = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i;

/** Keys an IPv6 client by its /64, the smallest block one subscriber is usually given, or by a wider prefix; IPv4 by its address. */
export const rateLimitAddress = (address: string, prefixGroups = 4): string => {
  const mapped = IPV4_MAPPED.exec(address)?.[1];
  if (mapped) return mapped;
  if (!isIPv6(address)) return address;
  const [head, tail] = address.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups =
    tail === undefined
      ? left
      : [
          ...left,
          ...Array.from({ length: 8 - left.length - right.length }, () => "0"),
          ...right,
        ];
  const prefix = groups
    .slice(0, prefixGroups)
    .map((group) => Number.parseInt(group, 16).toString(16));
  return `${prefix.join(":")}::/${prefixGroups * 16}`;
};

/** Behind the trusted proxy only the rightmost X-Forwarded-For entry is not client-supplied. */
export const createClientIpResolver =
  (trustedProxy: boolean) =>
  (c: Context): string => {
    // shortcut: trusts exactly one proxy hop, so behind chained proxies every client shares the last hop's address and the /auth per-IP limits turn global; count trusted hops from the right once a deployment chains proxies
    const forwarded = trustedProxy
      ? c.req.header("x-forwarded-for")?.split(",").at(-1)?.trim()
      : undefined;
    return forwarded || (getConnInfo(c).remote.address ?? "unknown");
  };
