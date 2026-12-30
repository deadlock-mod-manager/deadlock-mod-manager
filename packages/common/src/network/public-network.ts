import { lookup } from "node:dns";
import type { IncomingMessage } from "node:http";
import { request } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { err, ok, okAsync, Result, ResultAsync } from "neverthrow";
import { ProviderError } from "../errors/generic";
import { PublicNetworkError } from "../errors/network";
import type { PublicFetchOptions } from "./types";

const MAX_URL_LENGTH = 8192;

const parseIpv4 = (address: string): number[] =>
  address.split(".").map((part) => Number.parseInt(part, 10));

const isPublicIpv4 = ([a, b, c]: number[]): boolean =>
  !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  );

/** The eight 16-bit groups of a valid IPv6 address, ignoring any zone ID. */
export const parseIpv6 = (address: string): number[] => {
  let text = address.split("%")[0];
  const lastGroupStart = text.lastIndexOf(":") + 1;
  const lastGroup = text.slice(lastGroupStart);
  if (lastGroup.includes(".")) {
    const [a, b, c, d] = parseIpv4(lastGroup);
    text = `${text.slice(0, lastGroupStart)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = text.split("::");
  const headGroups = head ? head.split(":") : [];
  const tailGroups = tail ? tail.split(":") : [];
  const zeros =
    tail === undefined ? 0 : 8 - headGroups.length - tailGroups.length;
  return [...headGroups, ...Array<string>(zeros).fill("0"), ...tailGroups].map(
    (group) => Number.parseInt(group, 16),
  );
};

const isPublicIpv6 = (segments: number[]): boolean => {
  const [s0, s1, s2, s3, s4, s5, s6, s7] = segments;
  if (s0 === 0 && s1 === 0 && s2 === 0 && s3 === 0 && s4 === 0) {
    return (
      s5 === 0xffff && isPublicIpv4([s6 >> 8, s6 & 0xff, s7 >> 8, s7 & 0xff])
    );
  }
  // Global unicast only, minus 6to4, Teredo/protocol, documentation ranges
  return (
    (s0 & 0xe000) === 0x2000 &&
    s0 !== 0x2002 &&
    !(s0 === 0x2001 && s1 < 0x0200) &&
    !(s0 === 0x2001 && s1 === 0x0db8) &&
    !(s0 === 0x3fff && s1 < 0x1000)
  );
};

/** False for private, loopback, link-local, reserved and other non-public addresses. */
export const isPublicIp = (address: string): boolean => {
  const version = isIP(address);
  if (version === 4) return isPublicIpv4(parseIpv4(address));
  if (version === 6) return isPublicIpv6(parseIpv6(address));
  return false;
};

/**
 * A credential-free public HTTPS URL without a fragment. Host names are only
 * checked by name here; every request re-checks the addresses they resolve to.
 */
export const parsePublicHttpsUrl = (
  value: string,
  base?: URL,
): Result<URL, PublicNetworkError> => {
  if (value.length > MAX_URL_LENGTH) {
    return err(
      new PublicNetworkError(
        `URL exceeds the ${MAX_URL_LENGTH}-character limit`,
      ),
    );
  }
  return Result.fromThrowable(
    () => new URL(value, base),
    () => new PublicNetworkError(`Invalid URL: ${value.slice(0, 200)}`),
  )().andThen((url) => {
    if (url.protocol !== "https:") {
      return err(new PublicNetworkError("Only HTTPS URLs are accepted"));
    }
    if (url.username || url.password || !url.hostname) {
      return err(
        new PublicNetworkError("URLs need a host and cannot carry credentials"),
      );
    }
    const host = url.hostname
      .replace(/^\[|\]$/g, "")
      .replace(/\.$/, "")
      .toLowerCase();
    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      (isIP(host) !== 0 && !isPublicIp(host))
    ) {
      return err(
        new PublicNetworkError("URLs must point at the public internet"),
      );
    }
    url.hash = "";
    return ok(url);
  });
};

/** Resolves like the default lookup but fails when any address is not public. */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { all: true }, (error, addresses) => {
    if (error) {
      callback(error, []);
      return;
    }
    if (
      addresses.length === 0 ||
      addresses.some(({ address }) => !isPublicIp(address))
    ) {
      callback(
        new PublicNetworkError(
          `${hostname} resolves to a private or reserved address`,
        ),
        [],
      );
      return;
    }
    if (options.all) {
      callback(null, addresses);
    } else {
      callback(null, addresses[0].address, addresses[0].family);
    }
  });
};

const isRedirect = (status: number) => status >= 300 && status < 400;

const hasBody = (status: number) =>
  status >= 200 && status < 300 && status !== 204 && status !== 205;

const requestOnce = (
  url: URL,
  { signal, headers }: PublicFetchOptions,
): ResultAsync<IncomingMessage, PublicNetworkError | ProviderError> =>
  new ResultAsync(
    new Promise((resolve) => {
      const req = request(
        url,
        { method: "GET", agent: false, lookup: publicLookup, signal, headers },
        (message) => resolve(ok(message)),
      );
      req.on("error", (error) =>
        resolve(
          err(
            error instanceof PublicNetworkError
              ? error
              : new ProviderError(`Could not reach ${url.host}`, error),
          ),
        ),
      );
      req.end();
    }),
  );

const toResponse = (message: IncomingMessage): Response => {
  const status = message.statusCode ?? 0;
  const headers = new Headers();
  for (const [name, value] of Object.entries(message.headers)) {
    for (const item of [value ?? []].flat()) headers.append(name, item);
  }
  const init = { status, statusText: message.statusMessage, headers };
  if (!hasBody(status)) {
    message.destroy();
    return new Response(null, init);
  }
  const chunks = message[Symbol.asyncIterator]();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const chunk = await chunks.next();
      if (chunk.done) controller.close();
      else controller.enqueue(chunk.value);
    },
    cancel() {
      message.destroy();
    },
  });
  return new Response(body, init);
};

/**
 * GETs a public HTTPS URL. Redirects are followed by hand so every hop passes
 * the URL and resolved-address checks again; once `maxRedirects` is spent the
 * next redirect is returned as the response, without its body. Unreachable
 * hosts, and requests the signal aborts, fail with a ProviderError.
 */
export const publicFetch = (
  url: URL,
  options: PublicFetchOptions,
): ResultAsync<Response, PublicNetworkError | ProviderError> => {
  const follow = (
    target: URL,
    redirects: number,
  ): ResultAsync<Response, PublicNetworkError | ProviderError> =>
    requestOnce(target, options).andThen((message) => {
      const location = message.headers.location;
      if (
        !isRedirect(message.statusCode ?? 0) ||
        !location ||
        redirects >= options.maxRedirects
      ) {
        return okAsync(toResponse(message));
      }
      message.destroy();
      return parsePublicHttpsUrl(location, target).asyncAndThen((next) =>
        follow(next, redirects + 1),
      );
    });
  return parsePublicHttpsUrl(url.href).asyncAndThen((checked) =>
    follow(checked, 0),
  );
};
