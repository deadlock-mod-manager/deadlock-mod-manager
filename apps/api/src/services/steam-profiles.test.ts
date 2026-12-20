import { describe, expect, mock, test } from "bun:test";
import { fetchSteamPersona, resolveSteamVanity } from "./steam-profiles";

const KEY = "SECRET-STEAM-KEY";
const ID = "76561198000000042";

type SteamUserAnswer = {
  response: {
    success?: number;
    steamid?: string;
    message?: string;
    players?: Record<string, string>[];
  };
};

const answer = (body: SteamUserAnswer) => mock(async () => Response.json(body));

describe("resolveSteamVanity", () => {
  test("returns the SteamID64 Steam resolves the name to", async () => {
    const fetcher = answer({ response: { success: 1, steamid: ID } });

    expect(await resolveSteamVanity("gaben", KEY, fetcher)).toBe(ID);
  });

  test("returns null when no profile uses the name", async () => {
    const fetcher = answer({ response: { success: 42, message: "No match" } });

    expect(await resolveSteamVanity("nobody", KEY, fetcher)).toBeNull();
  });

  test("keeps the key out of the error when Steam fails", async () => {
    const fetcher = mock(async () => {
      throw new Error(`fetch failed for https://x/?key=${KEY}`);
    });

    const failure = resolveSteamVanity("gaben", KEY, fetcher);

    await expect(failure).rejects.toThrow("unreachable");
    await failure.catch((error: Error) => {
      expect(error.message).not.toContain(KEY);
      expect(error.cause).toBeUndefined();
    });
  });
});

describe("fetchSteamPersona", () => {
  test("drops an avatar outside Steam's image hosts", async () => {
    const fetcher = answer({
      response: {
        players: [
          {
            steamid: ID,
            personaname: "Rook",
            avatarmedium: "https://evil.example.com/a.jpg",
            realname: "Not sent on",
          },
        ],
      },
    });

    expect(await fetchSteamPersona(ID, KEY, fetcher)).toEqual({
      name: "Rook",
      avatarUrl: null,
    });
  });

  test("returns null for an unknown SteamID64", async () => {
    const fetcher = answer({ response: { players: [] } });

    expect(await fetchSteamPersona(ID, KEY, fetcher)).toBeNull();
  });
});
