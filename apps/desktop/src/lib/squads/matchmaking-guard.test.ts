import { describe, expect, it } from "bun:test";
import { matchmakingPause, pauseTransition } from "./matchmaking-guard";

describe("matchmakingPause", () => {
  it("pauses for matchmaking and whenever the log cannot tell", () => {
    expect(matchmakingPause("idle")).toBeNull();
    expect(matchmakingPause("active")).toBe("matchmaking");
    expect(matchmakingPause("member")).toBe("partyMember");
    expect(matchmakingPause("unknown")).toBe("noConsoleLog");
    expect(matchmakingPause(null)).toBe("noConsoleLog");
  });
});

describe("pauseTransition", () => {
  it("removes on entering a pause, once, and applies again on leaving it", () => {
    expect(pauseTransition(null, "matchmaking")).toBe("pause");
    expect(pauseTransition("matchmaking", "matchmaking")).toBeNull();
    expect(pauseTransition("noConsoleLog", "matchmaking")).toBe("pause");
    expect(pauseTransition("matchmaking", null)).toBe("resume");
    expect(pauseTransition(null, null)).toBeNull();
  });
});
