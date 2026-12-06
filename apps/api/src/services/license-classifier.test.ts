import { describe, expect, it } from "bun:test";
import {
  type LicenseResult,
  licensePlainText,
  restrictionFor,
  settleInCode,
} from "./license-classifier";

const jev = (
  verdict: LicenseResult["verdict"],
  confidence: number,
  blanketEditBan: number,
  appliesToThisMod = 1,
): LicenseResult => ({
  verdict,
  confidence,
  classification: { probabilities: {}, blanketEditBan, appliesToThisMod },
  modelVersion: "jev-test",
});

describe("settleInCode", () => {
  it("settles Creative Commons licenses without asking the model", () => {
    expect(settleInCode("CC BY-NC-ND 4.0")?.verdict).toBe("sharing_only");
    expect(
      settleInCode(
        licensePlainText(
          '<a rel="license" href="http://creativecommons.org/licenses/by-nc-nd/4.0/"><img src="x.png" /></a><br />This work is licensed under a <a rel="license" href="http://creativecommons.org/licenses/by-nc-nd/4.0/">Creative Commons Attribution-NonCommercial-NoDerivatives 4.0 International License</a>.',
        ),
      )?.verdict,
    ).toBe("sharing_only");
  });

  it("leaves a restriction beside a CC license to the model", () => {
    expect(
      settleInCode(
        "You may not edit my model unless you've contacted me. CC BY-NC-ND 4.0",
      ),
    ).toBeNull();
  });
});

describe("restrictionFor", () => {
  it("blocks only a confident blanket ban and warns on everything else restrictive", () => {
    expect(
      restrictionFor(jev("forbidden", 0.9, 0.95), "No edits.")?.level,
    ).toBe("forbidden");
    expect(
      restrictionFor(jev("forbidden", 0.7, 0.95), "No edits.")?.level,
    ).toBe("permission");
    expect(restrictionFor(jev("ask_first", 0.9, 0.1), "Ask me.")?.level).toBe(
      "permission",
    );
    expect(
      restrictionFor(jev("sharing_only", 0.9, 0.1), "No reuploads."),
    ).toBeNull();
  });

  it("skips a mod the license names as an exception", () => {
    expect(
      restrictionFor(
        jev("partially_forbidden", 0.9, 0.2, 0.1),
        "Only this one.",
      ),
    ).toBeNull();
  });
});
