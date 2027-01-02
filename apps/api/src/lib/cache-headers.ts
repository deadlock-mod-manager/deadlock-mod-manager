const PUBLIC_CATALOG_PATH = /^\/api\/v[12]\/mods(\/|$)/;
const FRIENDS_PATH = /^\/api\/v3\/friends(\/|$)/;

/** Only the public catalog may sit in shared caches; what friends share must never be stored. */
export const applyCacheHeaders = (path: string, headers: Headers): void => {
  if (PUBLIC_CATALOG_PATH.test(path)) {
    headers.set(
      "Cache-Control",
      "public, max-age=3600, s-maxage=3600, stale-while-revalidate=3600",
    );
    headers.set("Vary", "Accept-Encoding");
  } else if (FRIENDS_PATH.test(path)) {
    headers.set("Cache-Control", "no-store");
  }
};
