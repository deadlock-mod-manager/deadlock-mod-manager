import { describe, expect, it } from "bun:test";
import { parseInviteInput } from "./invite-link";

const CODE = "Ab3_dE-fGh1jKl2mNo3p";

describe("parseInviteInput", () => {
  it.each([
    ["https://sync.example.com", "https://sync.example.com", null],
    ["  https://sync.example.com/ ", "https://sync.example.com", null],
    [`https://sync.example.com/join/${CODE}`, "https://sync.example.com", CODE],
    [
      `https://Sync.Example.com:8443/join/${CODE}/`,
      "https://sync.example.com:8443",
      CODE,
    ],
    [`http://localhost:3000/join/${CODE}`, "http://localhost:3000", CODE],
  ])("reads %s", (input, origin, code) => {
    expect(parseInviteInput(input)).toEqual({ origin, code });
  });

  it.each([
    "",
    "sync.example.com",
    `http://sync.example.com/join/${CODE}`,
    `https://user:pass@sync.example.com/join/${CODE}`,
    `https://user@sync.example.com/join/${CODE}`,
    `https://sync.example.com/join/${CODE}?next=x`,
    `https://sync.example.com/join/${CODE}#x`,
    `https://sync.example.com/other/${CODE}`,
    `https://sync.example.com/sub/join/${CODE}`,
    "https://sync.example.com/join/short",
    `https://sync.example.com/join/${CODE}%2F..`,
    `https://sync.example.com/join/${"a".repeat(65)}`,
    `javascript:alert(1)//join/${CODE}`,
  ])("refuses %s", (input) => {
    expect(parseInviteInput(input)).toBeNull();
  });
});
