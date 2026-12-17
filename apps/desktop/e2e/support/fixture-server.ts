import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export type FixtureRequest = {
  at: string;
  method: string;
  url: string;
  headers: Record<string, string | string[]>;
  bodyBytes: number;
  responseStatus?: number;
  responseBytes?: number;
  closedBeforeHeaders?: boolean;
  error?: string;
  /** The client's port, which tells connections apart. */
  remotePort?: number;
  endedAt?: string;
  /** The request body, kept only for routes with `captureBody`. */
  body?: string;
};

export type FixtureResponse = {
  status: number;
  headers?: Record<string, string>;
  body: string | Buffer;
  range?: boolean;
  headerDelayMs?: number;
  chunkBytes?: number;
  chunkDelayMs?: number;
  disconnectAfterBytes?: number;
  /** Consecutive requests this entry of a `sequence` answers. */
  repeat?: number;
  /**
   * A Range request starting at `at` (any Range request when `at` is left out)
   * gets the bytes from `serveFrom`, labelled as such.
   */
  rangeFrom?: { at?: number; serveFrom: number };
};

export type FixtureRoute = FixtureResponse & {
  method: string;
  path: string;
  query?: Record<string, string | string[]>;
  sequence?: readonly FixtureResponse[];
  captureBody?: boolean;
  /**
   * Answer with the body of the latest captured request to another route,
   * such as a profile just shared, or 404 before there is one. `select`
   * picks the part to answer with.
   */
  echoBodyOf?: {
    method: string;
    path: string;
    select?: (body: string) => string;
  };
  /**
   * Answer only once a request to another route has been answered, such as a
   * list after the action that changes it. Until then a later matching route
   * answers.
   */
  after?: { method: string; path: string };
};

export type FixtureServer = {
  origin: string;
  unmatchedRequests: () => readonly FixtureRequest[];
  requests: () => readonly FixtureRequest[];
  close: (artifactsDirectory?: string) => Promise<void>;
};

// Ends early when the client closes the connection.
const SPELLCHECK_DICTIONARY_HOST = "redirector.gvt1.com:443";

const delay = (response: ServerResponse, ms: number): Promise<void> =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      response.off("close", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    response.once("close", done);
  });

const sendFixture = async (
  request: IncomingMessage,
  response: ServerResponse,
  fixture: FixtureResponse,
  record: FixtureRequest,
): Promise<void> => {
  if (fixture.headerDelayMs) {
    await delay(response, fixture.headerDelayMs);
    if (response.destroyed) {
      record.closedBeforeHeaders = true;
      return;
    }
  }
  const body = Buffer.isBuffer(fixture.body)
    ? fixture.body
    : Buffer.from(fixture.body);
  let offset = 0;
  let status = fixture.status;
  const headers = {
    "content-type": Buffer.isBuffer(fixture.body)
      ? "application/octet-stream"
      : "application/json",
    ...fixture.headers,
  };
  let end = body.length;
  if (fixture.range && request.headers.range) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range);
    offset = match ? Number(match[1]) : body.length;
    end = match?.[2]
      ? Math.min(Number(match[2]) + 1, body.length)
      : body.length;
    if (!Number.isSafeInteger(offset) || offset >= end) {
      record.responseStatus = 416;
      record.responseBytes = 0;
      response.writeHead(416, { "content-range": `bytes */${body.length}` });
      response.end();
      return;
    }
    if (
      fixture.rangeFrom &&
      (fixture.rangeFrom.at === undefined || fixture.rangeFrom.at === offset)
    ) {
      const shift = fixture.rangeFrom.serveFrom - offset;
      offset = fixture.rangeFrom.serveFrom;
      if (match?.[2]) end = Math.min(end + shift, body.length);
      else end = body.length;
    }
    status = 206;
    response.setHeader(
      "content-range",
      `bytes ${offset}-${end - 1}/${body.length}`,
    );
  }
  record.responseStatus = status;
  record.responseBytes = 0;
  response.writeHead(status, {
    "content-length": String(end - offset),
    ...headers,
  });
  const limit =
    fixture.disconnectAfterBytes === undefined
      ? end
      : Math.min(end, offset + fixture.disconnectAfterBytes);
  const chunkBytes = fixture.chunkBytes ?? (body.length || 1);
  while (offset < limit && !response.destroyed) {
    const chunk = body.subarray(offset, Math.min(offset + chunkBytes, limit));
    response.write(chunk);
    record.responseBytes += chunk.length;
    offset += chunk.length;
    // No pause after the last chunk of a whole body, so `endedAt` marks its end.
    // A cut keeps it: destroying the socket at once can drop unsent bytes.
    if (
      fixture.chunkDelayMs &&
      (offset < limit || fixture.disconnectAfterBytes !== undefined)
    )
      await delay(response, fixture.chunkDelayMs);
  }
  if (fixture.disconnectAfterBytes !== undefined) response.destroy();
  else response.end();
};

// Each entry answers `repeat` requests in turn; the last one answers the rest.
const pickInSequence = (
  sequence: readonly FixtureResponse[],
  index: number,
): FixtureResponse => {
  let remaining = index;
  for (const entry of sequence) {
    const count = entry.repeat ?? 1;
    if (remaining < count) return entry;
    remaining -= count;
  }
  return sequence[sequence.length - 1];
};

const isSensitiveHeader = (name: string): boolean =>
  /(?:authorization|authentication|cookie|token|secret|password|api[-_]?key)/i.test(
    name,
  );

const redactUrl = (value: string): string => {
  const absolute = /^https?:\/\//i.test(value);
  const url = new URL(value, "http://127.0.0.1");
  for (const name of [...url.searchParams.keys()]) {
    if (
      /(?:token|secret|password|authorization|api[_-]?key|code)/i.test(name)
    ) {
      url.searchParams.set(name, "[REDACTED]");
    }
  }
  return absolute ? url.toString() : `${url.pathname}${url.search}${url.hash}`;
};

const headersFrom = (
  request: IncomingMessage,
): Record<string, string | string[]> => {
  const headers: Record<string, string | string[]> = {};
  for (const [name, value] of Object.entries(request.headers)) {
    if (value !== undefined) {
      headers[name] = isSensitiveHeader(name) ? "[REDACTED]" : value;
    }
  }
  return headers;
};

const respond = (
  response: ServerResponse,
  status: number,
  body: string,
  headers: Record<string, string> = { "content-type": "application/json" },
): void => {
  response.writeHead(status, headers);
  response.end(body);
};

export const startFixtureServer = async (
  recipe:
    | readonly FixtureRoute[]
    | ((origin: string) => readonly FixtureRoute[]) = [],
): Promise<FixtureServer> => {
  let routes: readonly FixtureRoute[] = [];
  const journal: FixtureRequest[] = [];
  const unmatched: FixtureRequest[] = [];
  const occurrences = new Map<FixtureRoute, number>();
  const handleRequest = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    const record: FixtureRequest = {
      at: new Date().toISOString(),
      method: request.method ?? "GET",
      url: redactUrl(request.url ?? "/"),
      headers: headersFrom(request),
      bodyBytes: 0,
      remotePort: request.socket.remotePort,
    };
    journal.push(record);
    const requestUrl = new URL(request.url ?? "/", "http://127.0.0.1");
    const answered = ({
      method,
      path: answeredPath,
    }: {
      method: string;
      path: string;
    }) =>
      journal.some(
        (entry) =>
          entry.endedAt !== undefined &&
          entry.method.toUpperCase() === method.toUpperCase() &&
          new URL(entry.url, "http://127.0.0.1").pathname === answeredPath,
      );
    const route = routes.find(
      (candidate) =>
        candidate.method.toUpperCase() === record.method.toUpperCase() &&
        candidate.path === requestUrl.pathname &&
        (!candidate.after || answered(candidate.after)) &&
        Object.entries(candidate.query ?? {}).every(([key, value]) =>
          Array.isArray(value)
            ? JSON.stringify(requestUrl.searchParams.getAll(key)) ===
              JSON.stringify(value)
            : requestUrl.searchParams.getAll(key).includes(value),
        ),
    );
    const chunks: Buffer[] = [];
    try {
      for await (const chunk of request) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        record.bodyBytes += bytes.byteLength;
        if (route?.captureBody) chunks.push(bytes);
      }
    } catch (error) {
      record.error = error instanceof Error ? error.message : String(error);
      unmatched.push(record);
      response.destroy();
      return;
    }

    if (request.url === "/__health") {
      respond(response, 200, JSON.stringify({ ok: true }));
      return;
    }
    if (request.url === "/__control/requests") {
      respond(response, 200, JSON.stringify({ requests: journal, unmatched }));
      return;
    }
    if (request.url?.startsWith("/__control")) {
      respond(response, 200, JSON.stringify({ ok: true }));
      return;
    }
    if (/^https?:\/\//i.test(record.url)) {
      unmatched.push(record);
      respond(
        response,
        502,
        JSON.stringify({
          error: "E2E fixture proxy blocked external transport",
          method: record.method,
          url: record.url,
        }),
      );
      return;
    }
    if (route?.captureBody)
      record.body = Buffer.concat(chunks).toString("utf8");
    if (route?.echoBodyOf) {
      const { method, path: echoedPath, select } = route.echoBodyOf;
      const source = journal.findLast(
        (entry) =>
          entry.method.toUpperCase() === method.toUpperCase() &&
          new URL(entry.url, "http://127.0.0.1").pathname === echoedPath &&
          entry.body !== undefined,
      );
      try {
        if (source?.body === undefined)
          respond(response, 404, JSON.stringify({ error: "Nothing captured" }));
        else {
          const body = select ? select(source.body) : source.body;
          await sendFixture(request, response, { ...route, body }, record);
        }
      } finally {
        record.endedAt = new Date().toISOString();
      }
      return;
    }
    if (route) {
      const index = occurrences.get(route) ?? 0;
      occurrences.set(route, index + 1);
      const fixture = route.sequence
        ? pickInSequence(route.sequence, index)
        : route;
      try {
        await sendFixture(request, response, fixture, record);
      } finally {
        record.endedAt = new Date().toISOString();
      }
      return;
    }
    unmatched.push(record);
    respond(
      response,
      501,
      JSON.stringify({
        error: "No deterministic fixture registered",
        method: record.method,
        url: record.url,
      }),
    );
  };
  const sockets = new Set<import("node:net").Socket>();
  const server = createServer((request, response) => {
    void handleRequest(request, response).catch((error) => {
      const record: FixtureRequest = {
        at: new Date().toISOString(),
        method: request.method ?? "GET",
        url: redactUrl(request.url ?? "/"),
        headers: headersFrom(request),
        bodyBytes: 0,
        error: error instanceof Error ? error.message : String(error),
      };
      journal.push(record);
      unmatched.push(record);
      response.destroy();
    });
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  const closeServer = async (): Promise<void> => {
    const deadline = setTimeout(() => {
      for (const socket of sockets) socket.destroy();
    }, 1000);
    try {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    } finally {
      clearTimeout(deadline);
    }
  };
  server.on("connect", (request, socket) => {
    socket.on("error", () => {
      // A blocked HTTPS client commonly resets the denied tunnel. The request
      // remains recorded and the reset must not crash the supervisor.
    });
    const record: FixtureRequest = {
      at: new Date().toISOString(),
      method: "CONNECT",
      url: redactUrl(request.url ?? "/"),
      headers: headersFrom(request),
      bodyBytes: 0,
    };
    journal.push(record);
    // Linux Chromium fetches a spell-check dictionary as the app's profile
    // starts, before the runtime can turn spell checking off for it.
    if (record.headers.host !== SPELLCHECK_DICTIONARY_HOST)
      unmatched.push(record);
    socket.end(
      "HTTP/1.1 502 E2E fixture proxy blocked external transport\r\n\r\n",
    );
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("Fixture server did not bind a TCP port");
  }
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    routes = typeof recipe === "function" ? recipe(origin) : recipe;
  } catch (error) {
    await closeServer();
    throw error;
  }
  return {
    origin,
    unmatchedRequests: () => unmatched,
    requests: () => journal,
    close: async (artifactsDirectory) => {
      await closeServer();
      if (artifactsDirectory === undefined) return;
      await mkdir(artifactsDirectory, { recursive: true });
      await writeFile(
        path.join(artifactsDirectory, "network.ndjson"),
        journal.map((record) => JSON.stringify(record)).join("\n") +
          (journal.length > 0 ? "\n" : ""),
      );
    },
  };
};
