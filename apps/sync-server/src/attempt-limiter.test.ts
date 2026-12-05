import { describe, expect, it } from "bun:test";
import { createAttemptLimiter } from "./attempt-limiter";

describe("createAttemptLimiter", () => {
  it("blocks a key past its attempts until its window ends", () => {
    const limiter = createAttemptLimiter(2, 1000);
    limiter.record(["a"], 0, 2);
    expect(limiter.isBlocked(["a"], 999)).toBe(true);
    expect(limiter.isBlocked(["b"], 999)).toBe(false);
    expect(limiter.isBlocked(["a"], 1000)).toBe(false);
  });

  it("drops the oldest window once it tracks too many live keys", () => {
    const limiter = createAttemptLimiter(1, 1000, 2);
    limiter.record(["a"], 0);
    limiter.record(["b"], 1);
    limiter.record(["a"], 2);
    expect(limiter.isBlocked(["a"], 3)).toBe(true);

    limiter.record(["c"], 3);
    expect(limiter.isBlocked(["a"], 4)).toBe(false);
    expect(limiter.isBlocked(["b"], 4)).toBe(true);
    expect(limiter.isBlocked(["c"], 4)).toBe(true);
  });

  it("restarts an expired key's window behind the live ones", () => {
    const limiter = createAttemptLimiter(1, 1000, 2);
    limiter.record(["a"], 0);
    limiter.record(["b"], 500);
    limiter.record(["a"], 1000);
    limiter.record(["c"], 1001);
    expect(limiter.isBlocked(["a"], 1002)).toBe(true);
    expect(limiter.isBlocked(["b"], 1002)).toBe(false);
  });
});
