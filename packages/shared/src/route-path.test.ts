import { describe, expect, it } from "vitest";
import { fillRoute } from "./route-path";
import { SYNC_ROUTES } from "./schemas/sync-login.schemas";

describe("fillRoute", () => {
  it("percent-encodes every filled segment", () => {
    expect(
      fillRoute(SYNC_ROUTES.squadMember, {
        squadId: "a/b",
        steamId: "76561190000000001",
      }),
    ).toBe("/v1/squads/a%2Fb/members/76561190000000001");
  });
});
