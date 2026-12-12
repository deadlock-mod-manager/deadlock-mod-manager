import { describe, expect, it } from "bun:test";
import type { LoadoutMod } from "@deadlock-mods/shared";
import type { ModFileTree } from "@/types/mods";
import {
  awaitsFileChoice,
  type ChoiceSubject,
  skinsNeedingFileChoice,
  withTriedSelection,
} from "./file-choice";

const shared = (remoteId: string, selectedFiles?: string[]): LoadoutMod => ({
  remoteId,
  submissionType: "mod",
  selectedFiles,
});

const files = (name: string): ChoiceSubject => ({ kind: "files", name });

const TREE: ModFileTree = {
  files: [],
  total_files: 0,
  has_multiple_files: true,
};
const variant = (name: string): ChoiceSubject => ({
  kind: "variant",
  name,
  tree: TREE,
});

describe("file choices", () => {
  it("waits on a choice only for selections already tried, in any order", () => {
    const tried = withTriedSelection(undefined, files("Multi"), {
      selectedFiles: ["b.zip", "a.zip"],
    });

    expect(awaitsFileChoice(tried, { selectedFiles: ["a.zip", "b.zip"] })).toBe(
      true,
    );
    expect(awaitsFileChoice(tried, {})).toBe(false);
    expect(awaitsFileChoice(undefined, {})).toBe(false);
  });

  it("tries a downloaded skin again only once the friend shares another VPK pick", () => {
    const red = [{ archive: "a.zip", path: "Red/pak01_dir.vpk" }];
    const tried = withTriedSelection(undefined, variant("Multi"), {});

    expect(awaitsFileChoice(tried, { selectedFiles: ["a.zip"] })).toBe(true);
    expect(awaitsFileChoice(tried, { selectedVpks: red })).toBe(false);
    expect(
      awaitsFileChoice(
        withTriedSelection(tried, variant("Multi"), { selectedVpks: red }),
        { selectedVpks: red },
      ),
    ).toBe(true);
  });

  it("lists a friend's skins still waiting on a file choice, before the download or after it", () => {
    const choices = new Map([
      ["a", withTriedSelection(undefined, files("A"), {})],
      ["b", withTriedSelection(undefined, files("B"), {})],
      ["c", withTriedSelection(undefined, files("C"), {})],
      ["e", withTriedSelection(undefined, variant("E"), {})],
      ["f", withTriedSelection(undefined, variant("F"), {})],
    ]);

    expect(
      skinsNeedingFileChoice(
        [
          shared("a"),
          shared("b", ["now-chosen.zip"]),
          shared("c"),
          shared("d"),
          shared("e"),
          shared("f"),
        ],
        choices,
        new Set(["c", "e"]),
      ),
    ).toEqual(["a", "e"]);
  });
});
