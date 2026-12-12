import { describe, expect, it } from "bun:test";
import { AnalyseVPKInputSchema } from "./vpk";

describe("AnalyseVPKInputSchema", () => {
  it("rejects an empty file, which bun:ffi cannot pass to the parser", () => {
    expect(
      AnalyseVPKInputSchema.safeParse({ vpk: new File([], "empty.vpk") })
        .success,
    ).toBe(false);
    expect(
      AnalyseVPKInputSchema.safeParse({ vpk: new File(["x"], "mod.vpk") })
        .success,
    ).toBe(true);
  });
});
