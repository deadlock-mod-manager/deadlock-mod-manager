import { describe, expect, it } from "bun:test";
import {
  type FriendIdentifier,
  parseFriendIdentifier,
} from "./friend-identifier";

describe("parseFriendIdentifier", () => {
  it.each<[string, FriendIdentifier]>([
    ["76561198000000001", { kind: "steamId", steamId: "76561198000000001" }],
    [
      " https://steamcommunity.com/profiles/76561198000000001/ ",
      { kind: "steamId", steamId: "76561198000000001" },
    ],
    ["steamcommunity.com/id/gabe", { kind: "steamVanity", vanity: "gabe" }],
    ["steamcommunity.com/groups/x", { kind: "invalid" }],
    [
      "76561180000000001",
      { kind: "discordId", discordId: "76561180000000001" },
    ],
    [
      "80351110224678912",
      { kind: "discordId", discordId: "80351110224678912" },
    ],
    [
      "12345678901234567890",
      { kind: "discordId", discordId: "12345678901234567890" },
    ],
    ["7656119800000000", { kind: "nameQuery", query: "7656119800000000" }],
    ["@Some.Player_1", { kind: "discordUsername", username: "some.player_1" }],
    ["@a", { kind: "invalid" }],
    ["@has space", { kind: "invalid" }],
    ["Haze main", { kind: "nameQuery", query: "Haze main" }],
    ["ab", { kind: "invalid" }],
    ["x".repeat(33), { kind: "invalid" }],
    ["   ", { kind: "empty" }],
  ])("reads %p", (text, expected) => {
    expect(parseFriendIdentifier(text)).toEqual(expected);
  });
});
