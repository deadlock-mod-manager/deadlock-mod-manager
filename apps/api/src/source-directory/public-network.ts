import { PublicNetworkError } from "@deadlock-mods/common";
import { publicFetch } from "@deadlock-mods/common/public-network";
import { err, ok, type Result, ResultAsync } from "neverthrow";
import type { PublicGetOptions } from "@/types/source-directory";
import { SourceLoadError } from "./errors";

const readBody = async (
  url: URL,
  response: Response,
  maxBytes: number,
  signal: AbortSignal,
): Promise<Result<Buffer, SourceLoadError>> => {
  if (!response.body) return ok(Buffer.alloc(0));
  const reader = response.body.getReader();
  // Cancelling resolves a pending read; an already errored stream rejects, which the read reports
  const cancel = () => {
    reader.cancel().catch(() => undefined);
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const chunk = await ResultAsync.fromPromise(
        reader.read(),
        (error) =>
          new SourceLoadError(
            `${url.href} response was interrupted`,
            error instanceof Error ? error : undefined,
          ),
      );
      if (signal.aborted) {
        return err(new SourceLoadError(`${url.href} timed out`));
      }
      if (chunk.isErr()) return err(chunk.error);
      if (chunk.value.done) return ok(Buffer.concat(chunks));
      size += chunk.value.value.length;
      if (size > maxBytes) {
        await reader.cancel();
        return err(
          new SourceLoadError(`${url.href} exceeds the ${maxBytes}-byte limit`),
        );
      }
      chunks.push(chunk.value.value);
    }
  } finally {
    signal.removeEventListener("abort", cancel);
  }
};

/**
 * GETs one public HTTPS URL into memory. Redirects are not followed: the
 * desktop rejects them for source documents too.
 */
export const getPublicDocument = (
  url: URL,
  options: PublicGetOptions,
): ResultAsync<Buffer, SourceLoadError> => {
  const signal = AbortSignal.timeout(options.timeoutMs);
  return publicFetch(url, {
    maxRedirects: 0,
    signal,
    headers: {
      accept: "application/json",
      "user-agent": "DeadlockModManager-SourceDirectory/1.0",
    },
  })
    .mapErr((error) => {
      if (signal.aborted) return new SourceLoadError(`${url.href} timed out`);
      if (error instanceof PublicNetworkError) {
        return SourceLoadError.fromPublicNetwork(error);
      }
      return new SourceLoadError(`${url.href} could not be reached`, error);
    })
    .andThen((response) => {
      const { status } = response;
      if (status < 200 || status >= 300) {
        return err(
          new SourceLoadError(
            status >= 300 && status < 400
              ? `${url.href} redirected (HTTP ${status}); publish the final URL instead`
              : `${url.href} returned HTTP ${status}`,
          ),
        );
      }
      if (Number(response.headers.get("content-length")) > options.maxBytes) {
        void response.body?.cancel();
        return err(
          new SourceLoadError(
            `${url.href} exceeds the ${options.maxBytes}-byte limit`,
          ),
        );
      }
      return new ResultAsync(readBody(url, response, options.maxBytes, signal));
    });
};
