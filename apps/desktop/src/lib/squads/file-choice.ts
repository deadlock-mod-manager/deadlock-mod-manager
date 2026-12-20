import type { LoadoutMod } from "@deadlock-mods/shared";
import type { ModFileTree } from "@/types/mods";

/**
 * A friend skin whose files could not be picked, with the shared selections
 * already tried this session: `files` before the download, `variant` once
 * downloaded, when no VPK pick inside its archives was shared.
 */
export type FileChoice =
  | { kind: "files"; name: string; tried: ReadonlySet<string> }
  | {
      kind: "variant";
      name: string;
      tried: ReadonlySet<string>;
      tree: ModFileTree;
    };

/** The archives and VPKs a friend shared with their copy of a skin. */
export type SharedSelection = {
  selectedFiles?: readonly string[];
  selectedVpks?: LoadoutMod["selectedVpks"];
};

const selectionKey = (
  kind: FileChoice["kind"],
  { selectedFiles = [], selectedVpks = [] }: SharedSelection,
) =>
  (kind === "files"
    ? [...selectedFiles]
    : selectedVpks.map(({ archive, path }) => `${archive}/${path}`)
  )
    .sort()
    .join("\n");

/** Each selection gets one try a session, so a new one the friend shares is tried again. */
export const awaitsFileChoice = (
  choice: FileChoice | undefined,
  shared: SharedSelection,
): boolean => choice?.tried.has(selectionKey(choice.kind, shared)) === true;

/** The skin a try is recorded for. */
export type ChoiceSubject =
  | { kind: "files"; name: string }
  | { kind: "variant"; name: string; tree: ModFileTree };

export const withTriedSelection = (
  choice: FileChoice | undefined,
  next: ChoiceSubject,
  shared: SharedSelection,
): FileChoice => ({
  ...next,
  tried: new Set(choice?.kind === next.kind ? choice.tried : []).add(
    selectionKey(next.kind, shared),
  ),
});

/** A files choice is settled once the skin is in the library, a variant choice once it is not. */
export const isStaleChoice = (choice: FileChoice, inLibrary: boolean) =>
  inLibrary === (choice.kind === "files");

/** Shared skins still waiting on a file choice; downloading or picking one settles it. */
export const skinsNeedingFileChoice = (
  mods: readonly LoadoutMod[],
  choices: ReadonlyMap<string, FileChoice>,
  inLibrary: ReadonlySet<string>,
): string[] =>
  mods
    .filter((mod) => {
      const choice = choices.get(mod.remoteId);
      return (
        choice !== undefined &&
        !isStaleChoice(choice, inLibrary.has(mod.remoteId)) &&
        awaitsFileChoice(choice, mod)
      );
    })
    .map((mod) => mod.remoteId);
