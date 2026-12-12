import type { LoadoutMod } from "@deadlock-mods/shared";
import { createLogger } from "@/lib/logger";
import {
  disabledVpkSelection,
  friendFileSelection,
  previousInstallSelection,
  requiresFileSelection,
} from "@/lib/mods/mod-variants";
import { readModFileTree } from "@/lib/mods/read-mod-file-tree";
import { silentFileTree } from "@/lib/mods/silent-file-tree";
import { getProfileVpkSnapshot } from "@/lib/tauri-commands";
import type { LocalMod, ModFileTree } from "@/types/mods";
import type { ProfileVpkSnapshot, VpkManifest } from "@/types/profiles";

const logger = createLogger("squad-file-choice");

/**
 * Files the user picked for a skin with several VPKs, by remote id: on the
 * Squads page for a friend's skin, or in the Wardrobe for their own.
 * shortcut: lost on app restart, so a wardrobe pick still waiting then is
 * dropped at game close; persist it per mod if users hit that.
 */
const chosenTrees = new Map<string, ModFileTree>();

export const rememberChosenTree = (remoteId: string, tree: ModFileTree) =>
  chosenTrees.set(remoteId, tree);

export const clearChosenTrees = () => chosenTrees.clear();

/** The friend's copy of a skin, whose shared archives and VPKs pick its files. */
type FriendSelection = Pick<LoadoutMod, "selectedFiles" | "selectedVpks">;

/**
 * A friend's skin never guesses from the download: the earlier install's pick,
 * then the user's own, then the archives and VPKs the friend shared; without
 * any, a choice between several VPKs is left to the user.
 */
const friendSkinTree = async (
  mod: LocalMod,
  manifest: VpkManifest | undefined,
  friend: FriendSelection,
  chosen: ModFileTree | undefined,
): Promise<ModFileTree | null> => {
  const picked = previousInstallSelection(mod, manifest) ?? chosen;
  if (picked) return picked;
  const tree = mod.installedFileTree ?? (await readModFileTree(mod));
  return requiresFileSelection(tree) || friend.selectedFiles?.length
    ? friendFileSelection(tree, friend)
    : tree;
};

/** The user's own skin: their Wardrobe pick stands in for the download-time choice, never for an earlier install's. */
const ownSkinTree = async (
  mod: LocalMod,
  manifest: VpkManifest | undefined,
  chosen: ModFileTree | undefined,
): Promise<ModFileTree | null> => {
  if (!chosen) return silentFileTree(mod, manifest);
  if (mod.installedFileTree) {
    return requiresFileSelection(mod.installedFileTree)
      ? (previousInstallSelection(mod, manifest) ?? chosen)
      : mod.installedFileTree;
  }
  const tree = await readModFileTree(mod);
  return tree.has_multiple_files ? chosen : tree;
};

type Snapshot = Pick<ProfileVpkSnapshot, "manifest" | "files">;

/**
 * The files a squad skin goes on with, for the next-match overlay and the
 * install at game close alike. A download whose files cannot be read (its
 * archives were cleaned up) falls back to the VPKs its profile entry kept
 * disabled. Null when nothing would be selected: no silent install puts on
 * every VPK.
 */
export const squadSkinTree = async (
  mod: LocalMod,
  snapshot: Snapshot | undefined,
  friend: FriendSelection | undefined,
  chosen: ModFileTree | undefined,
): Promise<ModFileTree | null> => {
  const read = await (
    friend
      ? friendSkinTree(mod, snapshot?.manifest, friend, chosen)
      : ownSkinTree(mod, snapshot?.manifest, chosen)
  ).catch(() => undefined);
  // Null means a choice between files that could be read.
  const tree =
    read === null || (read && read.files.length > 0) || !snapshot
      ? read
      : (disabledVpkSelection(mod.remoteId, snapshot) ?? read);
  return tree?.files.some((file) => file.is_selected) ? tree : null;
};

export type SquadSkinResolver = {
  /** Read once, on first use; undefined when the profile's files could not be read. */
  snapshot: () => Promise<ProfileVpkSnapshot | undefined>;
  /** `friend` is the friend's copy for a friend's skin; omitted for the user's own. */
  resolveSquadSkinTree: (
    mod: LocalMod,
    friend?: FriendSelection,
  ) => Promise<ModFileTree | null>;
};

/** Resolves squad skins in one profile with one read of its files and the user's file picks. */
export const squadSkinResolver = (
  profileFolder: string | null,
): SquadSkinResolver => {
  let read: Promise<ProfileVpkSnapshot | undefined> | undefined;
  const snapshot = () => {
    read ??= getProfileVpkSnapshot(profileFolder).catch((error) => {
      logger
        .withMetadata({ profileFolder })
        .withError(error)
        .warn("Could not read the profile's files for squad skins");
      return undefined;
    });
    return read;
  };
  return {
    snapshot,
    resolveSquadSkinTree: async (mod, friend) =>
      squadSkinTree(
        mod,
        await snapshot(),
        friend,
        chosenTrees.get(mod.remoteId),
      ),
  };
};
