import { describe, expect, it } from "bun:test";
import {
  PICK_SEARCH_LIMIT,
  parsePickQuery,
  pickableResults,
  pickRemoteId,
} from "./pick-search";

const row = (remoteId: string, downloadable = true) => ({
  remoteId,
  downloadable,
});

describe("parsePickQuery", () => {
  it("reads pasted links and ids as references and anything else as a search", () => {
    expect(parsePickQuery("https://gamebanana.com/mods/123")).toEqual({
      kind: "reference",
      remoteId: "123",
    });
    expect(parsePickQuery("gamebanana.com/sounds/77")).toEqual({
      kind: "reference",
      remoteId: "snd-77",
    });
    expect(parsePickQuery(" 456 ")).toEqual({
      kind: "reference",
      remoteId: "456",
    });
    expect(parsePickQuery("  haze tweaks ")).toEqual({
      kind: "search",
      text: "haze tweaks",
    });
    expect(parsePickQuery("h")).toEqual({ kind: "empty" });
    expect(parsePickQuery("")).toEqual({ kind: "empty" });
  });
});

describe("pickRemoteId", () => {
  it("submits the chosen result, else a pasted reference, never search text", () => {
    expect(pickRemoteId("Haze tweaks", "123")).toBe("123");
    expect(pickRemoteId("https://gamebanana.com/mods/9", null)).toBe("9");
    expect(pickRemoteId("haze", null)).toBeNull();
  });
});

describe("pickableResults", () => {
  it("keeps only installable GameBanana rows, at most the limit", () => {
    const items = [
      row("local-0f8fad5b-d9cb-469f-a165-70867728950e"),
      row("wip-5"),
      row("7", false),
      ...Array.from({ length: PICK_SEARCH_LIMIT + 2 }, (_, index) =>
        row(String(index + 1)),
      ),
    ];
    const results = pickableResults(items);
    expect(results).toHaveLength(PICK_SEARCH_LIMIT);
    expect(results[0]?.remoteId).toBe("1");
  });
});
