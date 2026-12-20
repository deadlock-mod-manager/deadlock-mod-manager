import { describe, expect, it } from "bun:test";
import {
  ForbiddenError,
  NotFoundError,
  ProviderError,
  UnauthorizedError,
} from "@deadlock-mods/common/client-errors";
import { syncStatusError } from "./sync-errors";
import type { JsonValue } from "./sync-schemas";

const serverBody = { error: "No", code: "FORBIDDEN_ERROR" };

describe("syncStatusError", () => {
  it("signs out or keeps out only on the sync server's own answer", () => {
    expect(syncStatusError(401, serverBody)).toBeInstanceOf(UnauthorizedError);
    expect(syncStatusError(403, serverBody)).toBeInstanceOf(ForbiddenError);
    const foreign: JsonValue[] = [
      null,
      { message: "Forbidden" },
      { error: "No" },
    ];
    for (const body of foreign) {
      expect(syncStatusError(401, body)).toBeInstanceOf(ProviderError);
      expect(syncStatusError(403, body)).toBeInstanceOf(ProviderError);
    }
  });

  it("keeps the route, and the Steam IDs in it, out of the message", () => {
    const error = syncStatusError(404, null);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.message).toBe("Sync server answered HTTP 404");
  });
});
