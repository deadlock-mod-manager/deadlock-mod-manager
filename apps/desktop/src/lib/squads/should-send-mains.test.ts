import { describe, expect, it } from "bun:test";
import type { MainRoster } from "./main-priorities";
import { shouldSendMains } from "./should-send-mains";

const roster = (
  heroes: string[],
  priorities: MainRoster["priorities"] = {},
): MainRoster => ({ heroes, priorities });

describe("shouldSendMains", () => {
  it.each([
    ["nothing ever set", roster([]), undefined, false, false],
    ["empty already sent", roster([]), roster([]), true, false],
    ["picks, never sent", roster(["Haze"]), undefined, false, true],
    ["picks unchanged", roster(["Haze"]), roster(["Haze"]), false, false],
    [
      "picks changed",
      roster(["Haze", "Wraith"]),
      roster(["Haze"]),
      false,
      true,
    ],
    [
      "picks reordered",
      roster(["Wraith", "Haze"]),
      roster(["Haze", "Wraith"]),
      false,
      true,
    ],
    ["cleared after sending picks", roster([]), roster(["Haze"]), false, true],
    ["cleared this session, server unknown", roster([]), undefined, true, true],
    [
      "tier raised",
      roster(["Haze"], { Haze: "top" }),
      roster(["Haze"]),
      false,
      true,
    ],
    [
      "tier taken back",
      roster(["Haze"]),
      roster(["Haze"], { Haze: "high" }),
      false,
      true,
    ],
    [
      "same tiers in another key order",
      roster(["Haze", "Wraith"], { Wraith: "high", Haze: "top" }),
      roster(["Haze", "Wraith"], { Haze: "top", Wraith: "high" }),
      false,
      false,
    ],
  ] as const)(
    "%s",
    (_case, current, lastSent, clearedThisSession, expected) => {
      expect(shouldSendMains(current, lastSent, clearedThisSession)).toBe(
        expected,
      );
    },
  );
});
