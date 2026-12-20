import { describe, expect, it } from "bun:test";
import {
  parseSteamProfileReference,
  parseSteamVanityName,
} from "./steam-profile-reference";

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

describe("parseSteamVanityName", () => {
  it.each([
    ["https://steamcommunity.com/id/gabe_n-1", "gabe_n-1"],
    ["steamcommunity.com/id/gaben/", "gaben"],
    [" http://www.steamcommunity.com/id/GabeN ", "GabeN"],
  ])("reads %p", (value, name) => {
    expect(parseSteamVanityName(value)).toBe(name);
  });

  it.each([
    "gaben",
    "https://steamcommunity.com/id/gaben/games",
    "https://steamcommunity.com/id/gabe%2Fn",
    "https://steamcommunity.com/id/a",
    `https://steamcommunity.com/id/${"a".repeat(33)}`,
    "https://steamcommunity.com.example.com/id/gaben",
  ])("refuses %p", (value) => {
    expect(parseSteamVanityName(value)).toBeNull();
  });
});
