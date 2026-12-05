export interface PublicFetchOptions {
  /** Redirects to follow; the next one is returned as the response. */
  maxRedirects: number;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}
