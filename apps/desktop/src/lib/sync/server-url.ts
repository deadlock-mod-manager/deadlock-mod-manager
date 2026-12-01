const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

export const parseSyncServerUrl = (input: string): string | null => {
  const trimmed = input.trim();
  if (/[?#]/.test(trimmed)) return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  const secure =
    url.protocol === "https:" ||
    (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname));
  if (!secure || url.username || url.password || url.pathname !== "/") {
    return null;
  }
  return url.origin;
};

/** The host of a normalized server address, or null when the address is not one `parseSyncServerUrl` accepts. */
export const syncServerHost = (origin: string): string | null => {
  const parsed = parseSyncServerUrl(origin);
  return parsed === null ? null : new URL(parsed).host;
};
