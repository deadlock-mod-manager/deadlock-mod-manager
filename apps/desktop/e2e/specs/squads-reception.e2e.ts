// Squads over the DMM API: of two friends in a match, only the one the API
// reports as playing with the user has their skin downloaded and installed.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "@wdio/globals";
import { z } from "zod";
import { startApplication } from "../support/application";
import { closeApplication } from "../support/application-exit";
import { step } from "../support/evidence";
import { catalogVpk } from "../support/gamebanana-fixtures";
import { observeUntil, readPersistedDocument } from "../support/observations";
import { fixtureRequests, requestsTo } from "../support/squads-actions";
import {
  OPPONENT,
  SQUADS_SYNC_ROUTES,
  TEAMMATE,
} from "../support/squads-fixtures";
import { assertOwnedWorld } from "../support/world";

const squadsStateSchema = z.object({
  state: z.looseObject({
    localMods: z.array(
      z.looseObject({
        remoteId: z.string(),
        status: z.string(),
      }),
    ),
    friendSkinRecords: z.array(
      z.looseObject({
        memberId: z.string(),
        heroKey: z.string(),
        placedRemoteId: z.string(),
      }),
    ),
  }),
});

const readSquadsState = async (world: string) =>
  squadsStateSchema.parse(await readPersistedDocument(world)).state;

/** The VPKs in the addons folder that carry `modName`'s fixture bytes. */
const installedCopies = async (world: string, modName: string) => {
  const {
    configuration: { roots },
  } = await assertOwnedWorld(world);
  const addons = path.join(roots.game, "game", "citadel", "addons");
  const expected = catalogVpk(modName);
  const copies: string[] = [];
  for (const entry of await readdir(addons, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".vpk")) continue;
    const bytes = await readFile(path.join(addons, entry.name));
    if (bytes.equals(expected)) copies.push(entry.name);
  }
  return copies;
};

describe("Squads over the DMM API", () => {
  it("wears only the skin of the friend who plays with the user", async () => {
    const runtime = await startApplication();
    const world = runtime.roots.world;

    const state = await step("the teammate's skin is installed", () =>
      observeUntil(
        "teammate skin installed",
        () => readSquadsState(world),
        (current) =>
          current.localMods.some(
            (mod) =>
              mod.remoteId === TEAMMATE.mod.id && mod.status === "installed",
          ),
        60_000,
      ),
    );

    // The squad mark only holds an unanswered download; once installed, the
    // friend skin record is what tells it apart from the user's own mods.
    await step("it is recorded as the teammate's skin", async () => {
      expect(
        state.friendSkinRecords.map((record) => [
          record.memberId,
          record.heroKey,
          record.placedRemoteId,
        ]),
      ).toEqual([[TEAMMATE.steamId, TEAMMATE.mod.hero, TEAMMATE.mod.id]]);
      expect(await installedCopies(world, TEAMMATE.mod.name)).toHaveLength(1);
    });

    await step("the other friend's skin never comes down", async () => {
      expect(
        state.localMods.some((mod) => mod.remoteId === OPPONENT.mod.id),
      ).toBe(false);
      expect(await installedCopies(world, OPPONENT.mod.name)).toHaveLength(0);
      const requests = await fixtureRequests(world);
      expect(
        requestsTo(requests, "GET", `/dl/${OPPONENT.mod.id}`),
      ).toHaveLength(0);
      assert(
        requestsTo(requests, "GET", SQUADS_SYNC_ROUTES.squads).length > 0,
        "The friends squad was never read from the DMM API",
      );
    });

    await closeApplication(world, runtime.processId);

    const closed = await readSquadsState(world);
    const kept = closed.localMods.find(
      (mod) => mod.remoteId === TEAMMATE.mod.id,
    );
    assert.equal(kept?.status, "installed");
    assert.deepEqual(
      closed.friendSkinRecords.map((record) => record.placedRemoteId),
      [TEAMMATE.mod.id],
    );
    assert.equal((await installedCopies(world, TEAMMATE.mod.name)).length, 1);
  });
});
