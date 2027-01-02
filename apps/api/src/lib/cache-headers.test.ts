import { describe, expect, it } from "bun:test";
import { FRIEND_V3_ROUTES } from "@deadlock-mods/shared";
import { applyCacheHeaders } from "./cache-headers";

const cacheControl = (path: string) => {
  const headers = new Headers();
  applyCacheHeaders(path, headers);
  return headers.get("Cache-Control");
};

describe("applyCacheHeaders", () => {
  it("lets shared caches keep the public mod catalog", () => {
    for (const path of ["/api/v1/mods", "/api/v2/mods/123/downloads"]) {
      expect(cacheControl(path)).toStartWith("public,");
    }
  });

  it("keeps every friends route out of caches", () => {
    for (const route of Object.values(FRIEND_V3_ROUTES)) {
      expect(cacheControl(`/api${route}`)).toBe("no-store");
    }
  });
});
