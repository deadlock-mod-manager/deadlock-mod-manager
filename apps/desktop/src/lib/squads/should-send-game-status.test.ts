import { describe, expect, it } from "bun:test";
import type { GameActivity } from "@deadlock-mods/shared";
import type { GameActivitySnapshot } from "@/lib/tauri-commands";
import {
  GAME_STATUS_HEARTBEAT_MS,
  knownActivity,
  type ShouldSendGameStatusInput,
  shouldSendGameStatus,
} from "./should-send-game-status";

const A = "https://a.example.com";
const B = "https://b.example.com";
const NOW = 1_000_000;

const input = (
  overrides: Partial<ShouldSendGameStatusInput> = {},
): ShouldSendGameStatusInput => ({
  syncServerUrl: A,
  showWhenInGame: true,
  signedIn: true,
  gameRunning: true,
  activity: null,
  lastSent: null,
  now: NOW,
  ...overrides,
});

const sent = (
  inGame: boolean,
  ageMs = 0,
  activity: GameActivity | null = null,
) => ({
  origin: A,
  inGame,
  activity,
  at: NOW - ageMs,
});

const MATCH_HAZE: GameActivity = { phase: "match", heroKey: "haze" };

describe("shouldSendGameStatus", () => {
  it("sends true when the game starts", () => {
    expect(shouldSendGameStatus(input()).send).toEqual({
      origin: A,
      inGame: true,
      activity: null,
    });
  });

  it("sends false when the game closes", () => {
    expect(
      shouldSendGameStatus(input({ gameRunning: false, lastSent: sent(true) }))
        .send,
    ).toEqual({ origin: A, inGame: false, activity: null });
  });

  it("sends false once sharing is turned off, never true", () => {
    expect(
      shouldSendGameStatus(
        input({ showWhenInGame: false, lastSent: sent(true) }),
      ).send,
    ).toEqual({ origin: A, inGame: false, activity: null });
    expect(
      shouldSendGameStatus(input({ showWhenInGame: false })).send,
    ).toBeNull();
  });

  it("repeats true once a heartbeat has passed, not before", () => {
    expect(
      shouldSendGameStatus(
        input({ lastSent: sent(true, GAME_STATUS_HEARTBEAT_MS - 1) }),
      ).send,
    ).toBeNull();
    expect(
      shouldSendGameStatus(
        input({ lastSent: sent(true, GAME_STATUS_HEARTBEAT_MS) }),
      ).send,
    ).toEqual({ origin: A, inGame: true, activity: null });
  });

  it("stays quiet while the game is closed and nothing was sent", () => {
    expect(shouldSendGameStatus(input({ gameRunning: false })).send).toBeNull();
    expect(
      shouldSendGameStatus(
        input({
          gameRunning: false,
          lastSent: sent(false, 10 * GAME_STATUS_HEARTBEAT_MS),
        }),
      ).send,
    ).toBeNull();
  });

  it.each([
    ["no server", { syncServerUrl: null }],
    ["signed out", { signedIn: false }],
  ])("sends nothing with %s", (_name, overrides) => {
    expect(shouldSendGameStatus(input(overrides)).send).toBeNull();
  });

  it("clears an origin that is no longer published to, and sends to the new one", () => {
    const plan = shouldSendGameStatus(
      input({ syncServerUrl: B, lastSent: sent(true) }),
    );
    expect(plan.clear).toBe(A);
    expect(plan.send).toEqual({ origin: B, inGame: true, activity: null });
    expect(
      shouldSendGameStatus(input({ syncServerUrl: null, lastSent: sent(true) }))
        .clear,
    ).toBe(A);
  });

  it("does not clear an origin last sent false or still published to", () => {
    expect(
      shouldSendGameStatus(input({ syncServerUrl: B, lastSent: sent(false) }))
        .clear,
    ).toBeNull();
    expect(
      shouldSendGameStatus(input({ lastSent: sent(true) })).clear,
    ).toBeNull();
  });

  it("sends the activity when it changes, and plain in-game once it is unknown again", () => {
    expect(
      shouldSendGameStatus(
        input({ activity: MATCH_HAZE, lastSent: sent(true) }),
      ).send,
    ).toEqual({ origin: A, inGame: true, activity: MATCH_HAZE });
    expect(
      shouldSendGameStatus(
        input({
          activity: { phase: "match", heroKey: "inferno" },
          lastSent: sent(true, 0, MATCH_HAZE),
        }),
      ).send?.activity,
    ).toEqual({ phase: "match", heroKey: "inferno" });
    expect(
      shouldSendGameStatus(input({ lastSent: sent(true, 0, MATCH_HAZE) })).send,
    ).toEqual({ origin: A, inGame: true, activity: null });
    expect(
      shouldSendGameStatus(
        input({ activity: MATCH_HAZE, lastSent: sent(true, 0, MATCH_HAZE) }),
      ).send,
    ).toBeNull();
  });

  it("repeats the current activity with the heartbeat", () => {
    expect(
      shouldSendGameStatus(
        input({
          activity: MATCH_HAZE,
          lastSent: sent(true, GAME_STATUS_HEARTBEAT_MS, MATCH_HAZE),
        }),
      ).send,
    ).toEqual({ origin: A, inGame: true, activity: MATCH_HAZE });
  });

  it("never sends the activity while sharing is off or the game is closed", () => {
    expect(
      shouldSendGameStatus(
        input({ showWhenInGame: false, activity: MATCH_HAZE }),
      ).send,
    ).toBeNull();
    expect(
      shouldSendGameStatus(
        input({
          gameRunning: false,
          activity: MATCH_HAZE,
          lastSent: sent(true, 0, MATCH_HAZE),
        }),
      ).send,
    ).toEqual({ origin: A, inGame: false, activity: null });
  });
});

const SNAPSHOTS: [GameActivitySnapshot, GameActivity | null][] = [
  [{ phase: "unknown", heroKey: null }, null],
  [{ phase: "notRunning", heroKey: null }, null],
  [{ phase: "hideout", heroKey: "haze" }, { phase: "hideout" }],
  [{ phase: "match", heroKey: null }, { phase: "match" }],
  [{ phase: "match", heroKey: "haze" }, MATCH_HAZE],
];

describe("knownActivity", () => {
  it.each(SNAPSHOTS)("reads %o as %o", (snapshot, expected) => {
    expect(knownActivity(snapshot)).toEqual(expected);
  });
});
