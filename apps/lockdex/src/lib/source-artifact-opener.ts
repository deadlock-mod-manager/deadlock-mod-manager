import { PublicNetworkError } from "@deadlock-mods/common";
import {
  parsePublicHttpsUrl,
  publicFetch,
} from "@deadlock-mods/common/public-network";
import type { SourceDirectoryArtifactDownloadKind } from "@deadlock-mods/database";
import { z } from "zod";
import { PermanentIngestionError } from "./errors";

const MAX_REDIRECTS = 5;
const MAX_RESOLVER_BYTES = 64 * 1024;
const resolverResponseSchema = z.object({ url: z.string() });

/** Artifact URLs come from publishers, so a URL off the public internet is permanent. */
const requirePublicUrl = (value: string, base?: URL): URL => {
  const url = parsePublicHttpsUrl(value, base);
  if (url.isErr()) {
    throw new PermanentIngestionError(url.error.reason, url.error);
  }
  return url.value;
};

const fetchPublic = async (
  url: URL,
  signal: AbortSignal,
): Promise<Response> => {
  const response = await publicFetch(url, {
    maxRedirects: MAX_REDIRECTS,
    signal,
    headers: { "user-agent": "DeadlockModManager-Lockdex/1.0" },
  });
  if (response.isErr()) {
    const { error } = response;
    throw error instanceof PublicNetworkError
      ? new PermanentIngestionError(error.reason, error)
      : error;
  }
  const { status, headers } = response.value;
  if (status >= 300 && status < 400 && headers.has("location")) {
    throw new PermanentIngestionError("Artifact download redirected too often");
  }
  return response.value;
};

const readResolvedUrl = async (
  answer: Response,
  resolverUrl: URL,
): Promise<URL> => {
  if (!answer.body) {
    throw new PermanentIngestionError("Resolver answered without a body");
  }
  const reader = answer.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (
    let chunk = await reader.read();
    !chunk.done;
    chunk = await reader.read()
  ) {
    size += chunk.value.length;
    if (size > MAX_RESOLVER_BYTES) {
      await reader.cancel();
      throw new PermanentIngestionError("Resolver answer is too large");
    }
    chunks.push(chunk.value);
  }

  let parsed: z.ZodSafeParseResult<z.output<typeof resolverResponseSchema>>;
  try {
    parsed = resolverResponseSchema.safeParse(
      JSON.parse(Buffer.concat(chunks).toString("utf8")),
    );
  } catch (error) {
    throw new PermanentIngestionError(
      "Resolver answered with invalid JSON",
      error,
    );
  }
  if (!parsed.success) {
    throw new PermanentIngestionError("Resolver did not return a download URL");
  }
  return requirePublicUrl(parsed.data.url, resolverUrl);
};

/**
 * Opens a source directory artifact over public HTTPS only. A resolver
 * artifact's URL answers with `{ url }` JSON naming the real download.
 */
export const sourceArtifactOpener =
  (downloadKind: SourceDirectoryArtifactDownloadKind) =>
  async (value: string, signal: AbortSignal): Promise<Response> => {
    const url = requirePublicUrl(value);
    const answer = await fetchPublic(url, signal);
    if (downloadKind === "direct" || !answer.ok) return answer;
    return fetchPublic(await readResolvedUrl(answer, url), signal);
  };
