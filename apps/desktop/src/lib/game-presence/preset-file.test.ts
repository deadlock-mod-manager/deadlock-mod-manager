import { describe, expect, it } from "bun:test";
import { DEFAULT_PRESENCE_SETUP, EMPTY_PHASES } from "./constants";
import { parsePreset, serializePreset } from "./preset-file";

const setup = {
  ...DEFAULT_PRESENCE_SETUP,
  phases: {
    ...EMPTY_PHASES,
    soloMatch: {
      ...EMPTY_PHASES.soloMatch,
      largeImage: { source: "link" as const, url: "https://example.com/a.gif" },
    },
  },
  buttons: [{ label: "Profile", url: "https://example.com/me" }],
};
const file = { type: "dmm-discord-preset", version: 1, name: "Late", setup };

describe("preset files", () => {
  it("reads back what it wrote", () => {
    const text = serializePreset({ id: "local-id", name: "Late", setup });
    expect(parsePreset(text)).toMatchObject(file);
  });

  it.each([
    ["an http link", { buttons: [{ label: "x", url: "http://example.com" }] }],
    [
      "a script link",
      { buttons: [{ label: "x", url: "javascript:alert(1)" }] },
    ],
    ["a third button", { buttons: Array(3).fill(setup.buttons[0]) }],
  ])("refuses %s", (_, changes) => {
    const text = JSON.stringify({ ...file, setup: { ...setup, ...changes } });
    expect(() => parsePreset(text)).toThrow();
  });
});
