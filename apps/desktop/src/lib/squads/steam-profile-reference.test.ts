import { describe, expect, it } from "bun:test";
import { parseSteamProfileReference } from "./steam-profile-reference";

const ID = "76561198000000042";

describe("parseSteamProfileReference", () => {
  it.each([
    ID,
    ` ${ID} `,
    `https://steamcommunity.com/profiles/${ID}`,
    `https://steamcommunity.com/profiles/${ID}/`,
    `steamcommunity.com/profiles/${ID}`,
    `http://www.steamcommunity.com/profiles/${ID}`,
  ])("reads %p", (value) => {
    expect(parseSteamProfileReference(value)).toBe(ID);
  });

  it.each([
    "",
    "7656119800000004",
    "https://steamcommunity.com/id/somename",
    `https://steamcommunity.com/profiles/${ID}/games`,
    `https://steamcommunity.com.example.com/profiles/${ID}`,
    `https://example.com/profiles/${ID}`,
  ])("refuses %p", (value) => {
    expect(parseSteamProfileReference(value)).toBeNull();
  });
});
