import { describe, expect, it } from "bun:test";
import type { Loadout } from "@deadlock-mods/shared";
import {
  EMPTY_LOADOUT,
  type ShouldPublishInput,
  shouldPublish,
} from "./should-publish";

const A = "https://a.example.com";
const B = "https://b.example.com";

const loadout = (remoteId: string): Loadout => ({
  version: "1",
  heroes: [{ heroKey: "haze", mods: [{ remoteId, submissionType: "mod" }] }],
});

const input = (
  overrides: Partial<ShouldPublishInput> = {},
): ShouldPublishInput => ({
  syncServerUrl: A,
  shareSkins: true,
  signedIn: true,
  builtLoadout: loadout("1"),
  lastPublished: new Map(),
  gameLaunchRandomizerPending: false,
  ...overrides,
});

describe("shouldPublish", () => {
  it("publishes to the server when sharing and signed in", () => {
    expect(shouldPublish(input())).toEqual({
      publish: { origin: A, loadout: loadout("1") },
      clear: [],
    });
  });

  it("publishes an empty loadout when nothing was published yet", () => {
    expect(
      shouldPublish(input({ builtLoadout: EMPTY_LOADOUT })).publish,
    ).not.toBeNull();
  });

  it.each([
    ["no server", { syncServerUrl: null }],
    ["sharing off", { shareSkins: false }],
    ["signed out", { signedIn: false }],
    ["unchanged", { lastPublished: new Map([[A, loadout("1")]]) }],
  ])("does not publish with %s", (_name, overrides) => {
    expect(shouldPublish(input(overrides)).publish).toBeNull();
  });

  it("publishes a changed loadout", () => {
    const { publish } = shouldPublish(
      input({ lastPublished: new Map([[A, loadout("2")]]) }),
    );
    expect(publish?.loadout).toEqual(loadout("1"));
  });

  it("clears an origin once sharing turns off", () => {
    const plan = shouldPublish(
      input({ shareSkins: false, lastPublished: new Map([[A, loadout("1")]]) }),
    );
    expect(plan).toEqual({ publish: null, clear: [A] });
  });

  it("clears the old origin and publishes to the new one", () => {
    const plan = shouldPublish(
      input({ syncServerUrl: B, lastPublished: new Map([[A, loadout("1")]]) }),
    );
    expect(plan.clear).toEqual([A]);
    expect(plan.publish?.origin).toBe(B);
  });

  it("does not clear an origin already cleared", () => {
    const plan = shouldPublish(
      input({
        shareSkins: false,
        lastPublished: new Map([[A, EMPTY_LOADOUT]]),
      }),
    );
    expect(plan.clear).toEqual([]);
  });

  it("clears a signed-in origin whose state is unknown while sharing is off", () => {
    expect(shouldPublish(input({ shareSkins: false }))).toEqual({
      publish: null,
      clear: [A],
    });
  });

  it.each([
    ["signed out", { signedIn: false }],
    ["no server", { syncServerUrl: null }],
    ["state known empty", { lastPublished: new Map([[A, EMPTY_LOADOUT]]) }],
  ])("does not clear an unknown origin with %s", (_name, overrides) => {
    expect(
      shouldPublish(input({ shareSkins: false, ...overrides })).clear,
    ).toEqual([]);
  });

  it("does not clear an unknown origin while sharing is on", () => {
    expect(shouldPublish(input()).clear).toEqual([]);
  });

  it("clears both a previously shared origin and an unknown signed-in one", () => {
    const plan = shouldPublish(
      input({
        shareSkins: false,
        syncServerUrl: B,
        lastPublished: new Map([[A, loadout("1")]]),
      }),
    );
    expect(plan.clear).toEqual([A, B]);
  });

  it("does nothing while the launch randomizer is swapping", () => {
    const plan = shouldPublish(
      input({
        shareSkins: false,
        lastPublished: new Map([[A, loadout("1")]]),
        gameLaunchRandomizerPending: true,
      }),
    );
    expect(plan).toEqual({ publish: null, clear: [] });
    expect(
      shouldPublish(input({ gameLaunchRandomizerPending: true })).publish,
    ).toBeNull();
  });
});
