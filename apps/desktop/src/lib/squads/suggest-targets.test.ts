import { describe, expect, it } from "bun:test";
import {
  MAX_SQUAD_PICKS,
  type Squad,
  type SquadPick,
} from "@deadlock-mods/shared";
import { suggestTargets } from "./suggest-targets";

const pick = (remoteId: string): SquadPick => ({
  remoteId,
  note: null,
  addedBy: "76561198000000001",
  addedAt: "2026-11-29T00:00:00.000Z",
});

const squad = (id: string, picks: SquadPick[] | undefined): Squad => ({
  id,
  name: `Squad ${id}`,
  ownerSteamId: "76561198000000001",
  expiresAt: null,
  createdAt: "2026-11-29T00:00:00.000Z",
  members: [],
  picks,
});

const catalogMod = { remoteId: "123", downloadable: true };

describe("suggestTargets", () => {
  it("hides the action when signed out, squadless or on a server without picks", () => {
    expect(
      suggestTargets({
        signedIn: false,
        squads: [squad("a", [])],
        mod: catalogMod,
      }),
    ).toBeNull();
    expect(
      suggestTargets({ signedIn: true, squads: undefined, mod: catalogMod }),
    ).toBeNull();
    expect(
      suggestTargets({ signedIn: true, squads: [], mod: catalogMod }),
    ).toBeNull();
    expect(
      suggestTargets({
        signedIn: true,
        squads: [squad("a", undefined)],
        mod: catalogMod,
      }),
    ).toBeNull();
  });

  it("hides the action for mods a pick cannot point at", () => {
    const squads = [squad("a", [])];
    for (const remoteId of [
      "local-0f8fad5b-d9cb-469f-a165-70867728950e",
      "wip-123",
      `source-${"a".repeat(64)}`,
    ]) {
      expect(
        suggestTargets({
          signedIn: true,
          squads,
          mod: { remoteId, downloadable: true },
        }),
      ).toBeNull();
    }
    expect(
      suggestTargets({
        signedIn: true,
        squads,
        mod: { remoteId: "123", downloadable: false },
      }),
    ).toBeNull();
  });

  it("offers every squad with picks and flags the ones that cannot take this mod", () => {
    const full = Array.from({ length: MAX_SQUAD_PICKS }, (_, index) =>
      pick(String(index + 1000)),
    );
    const targets = suggestTargets({
      signedIn: true,
      squads: [
        squad("open", [pick("9")]),
        squad("has-it", [pick("123")]),
        squad("full", full),
      ],
      mod: catalogMod,
    });
    expect(
      targets?.map(({ squad: { id }, blocked }) => ({ id, blocked })),
    ).toEqual([
      { id: "open", blocked: null },
      { id: "has-it", blocked: "alreadySuggested" },
      { id: "full", blocked: "full" },
    ]);
  });
});
