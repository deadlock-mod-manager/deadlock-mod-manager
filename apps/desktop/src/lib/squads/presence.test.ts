import { describe, expect, it } from "bun:test";
import { type MemberStatus, presenceDot } from "./presence";

const CASES: [MemberStatus, ReturnType<typeof presenceDot>][] = [
  ["playing", "online"],
  ["online", "online"],
  ["offline", "offline"],
  ["unknown", null],
];

describe("presenceDot", () => {
  it.each(CASES)(
    "marks a %s member with %p, leaving the controller to the activity badge",
    (status, dot) => {
      expect(presenceDot(status)).toBe(dot);
    },
  );
});
