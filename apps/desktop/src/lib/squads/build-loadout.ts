import {
  type Loadout,
  type LoadoutHero,
  type LoadoutMod,
  MAX_LOADOUT_BYTES,
  MAX_LOADOUT_HEROES,
  MAX_LOADOUT_MODS_PER_HERO,
  normalizeHero,
} from "@deadlock-mods/shared";
import type { HeroSelectableMod } from "@/lib/mods/hero-mods";
import { vpkPathInArchive, vpksPerArchive } from "@/lib/mods/mod-variants";
import { parseSubmissionSlug } from "@/lib/mods/submission-ref";
import type { OwnSkinPick } from "@/lib/store/slices/next-match-skins";
import { type LocalMod, type ModDownloadItem, ModStatus } from "@/types/mods";
import { heroActiveSkins } from "./hero-active-skins";
import type { HotSwapStatus } from "./hot-swap";

const MAX_SELECTED_FILES = 20;
const MAX_SELECTED_VPKS = 20;
const MAX_FILE_NAME_LENGTH = 255;
const MAX_HERO_KEY_LENGTH = 64;

export type LoadoutSourceMod = HeroSelectableMod &
  Pick<LocalMod, "isAudio" | "installedFileTree"> & {
    selectedDownloads?: ReadonlyArray<Pick<ModDownloadItem, "name">>;
    downloads?: ReadonlyArray<Pick<ModDownloadItem, "name">>;
  };

export type BuildLoadoutInput = {
  /** Mods enabled in the active profile. */
  mods: readonly LoadoutSourceMod[];
  /** Mods a friend placed here; they stay out of what this user publishes. */
  friendPlacedModIds: ReadonlySet<string>;
  /** The user's own skins a friend's skin took off; they still count as the user's choice. */
  displacedMods: readonly LoadoutSourceMod[];
  /** When not empty, only these heroes' skins are published. */
  mainHeroes: readonly string[];
  /** Skins picked in game, by hero, that replace the hero's skins; null is the default look. */
  ownPicks?: ReadonlyMap<string, LoadoutSourceMod | null>;
};

export type BuildLoadoutResult = {
  loadout: Loadout;
  /** What the loadout limits cut off, by hero and by mod. */
  dropped: { heroes: number; mods: number };
};

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Only catalog mods can be downloaded by a friend; local imports and native sources cannot. */
export const isCatalogMod = (remoteId: string): boolean => {
  const ref = parseSubmissionSlug(remoteId);
  return ref?.provider === "gamebanana" && ref.submissionType !== "wip";
};

const isValidHeroKey = (heroKey: string): boolean =>
  heroKey.length > 0 &&
  heroKey.length <= MAX_HERO_KEY_LENGTH &&
  heroKey === heroKey.trim();

type SelectedVpk = NonNullable<LoadoutMod["selectedVpks"]>[number];

/**
 * The VPKs ticked in selected archives that hold several. A partial list
 * would untick real choices on the receiver, so one over the limits is left out.
 */
const selectedVpksOf = (
  mod: LoadoutSourceMod,
  selectedFiles: readonly string[],
): SelectedVpk[] => {
  const files = mod.installedFileTree?.files ?? [];
  const perArchive = vpksPerArchive(files);
  const vpks = files
    .filter(
      (file) =>
        file.is_selected &&
        selectedFiles.includes(file.archive_name) &&
        (perArchive.get(file.archive_name) ?? 0) > 1,
    )
    .map((file) => ({
      archive: file.archive_name,
      path: vpkPathInArchive(file),
    }))
    .sort((a, b) => compare(a.archive, b.archive) || compare(a.path, b.path));
  const fits =
    vpks.length <= MAX_SELECTED_VPKS &&
    vpks.every(
      (vpk) => vpk.path.length > 0 && vpk.path.length <= MAX_FILE_NAME_LENGTH,
    );
  return fits ? vpks : [];
};

/**
 * The files the user picked; an empty pick is recorded too. A mod from before
 * picks were recorded falls back to the archives its installed tree selects
 * when each is a file the mod offers, else to the mod's only file; anything
 * else would be a guess.
 */
const chosenFileNames = (mod: LoadoutSourceMod): string[] => {
  if (mod.selectedDownloads) {
    return mod.selectedDownloads.map((download) => download.name);
  }
  const offered = new Set((mod.downloads ?? []).map(({ name }) => name));
  const files = mod.installedFileTree?.files ?? [];
  const installed = [
    ...new Set(
      files.filter((file) => file.is_selected).map((file) => file.archive_name),
    ),
  ];
  // Trees from before archives were tagged have no archive name at all.
  const tagged = files.every((file) => file.archive_name);
  if (
    tagged &&
    installed.length > 0 &&
    installed.every((name) => offered.has(name))
  ) {
    return installed;
  }
  return offered.size === 1 ? [...offered] : [];
};

const toLoadoutMod = (mod: LoadoutSourceMod): LoadoutMod => {
  const selectedFiles = [
    ...new Set(
      chosenFileNames(mod).filter(
        (name) => name.length > 0 && name.length <= MAX_FILE_NAME_LENGTH,
      ),
    ),
  ]
    .sort(compare)
    .slice(0, MAX_SELECTED_FILES);

  const loadoutMod: LoadoutMod = {
    remoteId: mod.remoteId,
    submissionType: mod.isAudio ? "sound" : "mod",
  };
  if (selectedFiles.length > 0) {
    loadoutMod.selectedFiles = selectedFiles;
  }
  const selectedVpks = selectedVpksOf(mod, selectedFiles);
  if (selectedVpks.length > 0) {
    loadoutMod.selectedVpks = selectedVpks;
  }
  return loadoutMod;
};

const sizeOf = (loadout: Loadout): number =>
  new TextEncoder().encode(JSON.stringify(loadout)).length;

const takeFirstMods = (
  heroes: readonly LoadoutHero[],
  count: number,
): LoadoutHero[] => {
  const kept: LoadoutHero[] = [];
  let left = count;
  for (const hero of heroes) {
    if (left <= 0) break;
    const mods = hero.mods.slice(0, left);
    left -= mods.length;
    kept.push({ heroKey: hero.heroKey, mods });
  }
  return kept;
};

const countMods = (heroes: readonly LoadoutHero[]): number =>
  heroes.reduce((total, hero) => total + hero.mods.length, 0);

const withHeroes = (heroes: LoadoutHero[]): Loadout => ({
  version: "1",
  heroes,
});

const withoutSelectedVpks = (heroes: readonly LoadoutHero[]): LoadoutHero[] =>
  heroes.map((hero) => ({
    heroKey: hero.heroKey,
    mods: hero.mods.map(({ selectedVpks: _dropped, ...mod }) => mod),
  }));

export function buildLoadout({
  mods,
  friendPlacedModIds,
  displacedMods,
  mainHeroes,
  ownPicks = new Map(),
}: BuildLoadoutInput): BuildLoadoutResult {
  const isShareable = (mod: LoadoutSourceMod) =>
    isCatalogMod(mod.remoteId) && !friendPlacedModIds.has(mod.remoteId);
  const shareable = [
    ...mods,
    ...displacedMods.map((mod) => ({ ...mod, status: ModStatus.Installed })),
  ].filter(isShareable);
  const skinsByHero = heroActiveSkins(shareable);
  for (const [heroKey, pick] of ownPicks) {
    skinsByHero.set(heroKey, pick && isShareable(pick) ? [pick] : []);
  }

  const candidates: LoadoutHero[] = [...skinsByHero]
    .filter(
      ([heroKey]) => mainHeroes.length === 0 || mainHeroes.includes(heroKey),
    )
    .map(([heroKey, skins]) => {
      const byId = new Map<string, LoadoutMod>();
      // Skins only: a friend's planner takes one mod per hero as that hero's skin.
      for (const mod of skins) {
        byId.set(mod.remoteId, toLoadoutMod(mod));
      }
      return {
        heroKey,
        mods: [...byId.values()].sort((a, b) =>
          compare(a.remoteId, b.remoteId),
        ),
      };
    })
    .filter((hero) => hero.mods.length > 0)
    .sort((a, b) => compare(a.heroKey, b.heroKey));

  const capped = candidates
    .filter((hero) => isValidHeroKey(hero.heroKey))
    .slice(0, MAX_LOADOUT_HEROES)
    .map((hero) => ({
      heroKey: hero.heroKey,
      mods: hero.mods.slice(0, MAX_LOADOUT_MODS_PER_HERO),
    }));

  let heroes = capped;
  // shortcut: every mod loses its VPK choice at once; keep the first mods' choices if loadouts often reach the cap.
  if (sizeOf(withHeroes(heroes)) > MAX_LOADOUT_BYTES) {
    heroes = withoutSelectedVpks(capped);
  }
  if (sizeOf(withHeroes(heroes)) > MAX_LOADOUT_BYTES) {
    const trimmed = heroes;
    let fits = 0;
    let over = countMods(trimmed);
    while (over - fits > 1) {
      const middle = Math.floor((fits + over) / 2);
      if (
        sizeOf(withHeroes(takeFirstMods(trimmed, middle))) <= MAX_LOADOUT_BYTES
      ) {
        fits = middle;
      } else {
        over = middle;
      }
    }
    heroes = takeFirstMods(trimmed, fits);
  }

  return {
    loadout: withHeroes(heroes),
    dropped: {
      heroes: candidates.length - heroes.length,
      mods: countMods(candidates) - countMods(heroes),
    },
  };
}

/** Whether the next match, as last prepared, leaves the hero's pick out. */
const nextMatchLeavesOut = (
  heroKey: string,
  status: HotSwapStatus | null,
): boolean => {
  switch (status?.kind) {
    case "applied":
      return !status.heroes.includes(heroKey);
    case "refused":
    case "failed":
    case "nothing":
    case "needsDownload":
      return true;
    default:
      return false;
  }
};

/**
 * The skins picked in game that friends see as the hero's skin. A pick counts
 * until the next match is known to leave it out, and until it is put on or
 * dropped once the game closes; one that can never go on does not count.
 */
export const shownOwnPicks = (
  picks: readonly Pick<OwnSkinPick, "heroKey" | "remoteId">[],
  localMods: readonly (LoadoutSourceMod &
    Pick<LocalMod, "usesCriticalPaths">)[],
  status: HotSwapStatus | null,
): Map<string, LoadoutSourceMod | null> => {
  const shown = new Map<string, LoadoutSourceMod | null>();
  for (const { heroKey, remoteId } of picks) {
    if (nextMatchLeavesOut(heroKey, status)) continue;
    if (remoteId === null) {
      shown.set(heroKey, null);
      continue;
    }
    const mod = localMods.find((entry) => entry.remoteId === remoteId);
    if (mod && !mod.usesCriticalPaths) shown.set(heroKey, mod);
  }
  return shown;
};

/**
 * Heroes with a skin the user could share that the roster keeps out of what
 * is published. Only heroes the roster picker lists: a manual override to an
 * unknown hero would take a roster slot the picker cannot show.
 */
// shortcut: the hero and byte caps can hide a few heroes; count from the grouped mods if a library ever nears them.
export const heroesOutsideRoster = (input: BuildLoadoutInput): string[] =>
  input.mainHeroes.length === 0
    ? []
    : buildLoadout({ ...input, mainHeroes: [] })
        .loadout.heroes.map((hero) => hero.heroKey)
        .filter(
          (heroKey) =>
            normalizeHero(heroKey) === heroKey &&
            !input.mainHeroes.includes(heroKey),
        );

const sameFiles = (
  a: readonly string[] | undefined,
  b: readonly string[] | undefined,
): boolean => {
  const left = a ?? [];
  const right = b ?? [];
  return (
    left.length === right.length &&
    left.every((name, index) => name === right[index])
  );
};

const sameVpks = (
  a: readonly SelectedVpk[] = [],
  b: readonly SelectedVpk[] = [],
): boolean =>
  a.length === b.length &&
  a.every(
    (vpk, index) =>
      vpk.archive === b[index].archive && vpk.path === b[index].path,
  );

const sameMod = (a: LoadoutMod, b: LoadoutMod): boolean =>
  a.remoteId === b.remoteId &&
  a.submissionType === b.submissionType &&
  sameFiles(a.selectedFiles, b.selectedFiles) &&
  sameVpks(a.selectedVpks, b.selectedVpks);

/** Compares in order: buildLoadout always emits heroes, mods and files sorted. */
export function loadoutsEqual(a: Loadout, b: Loadout): boolean {
  return (
    a.version === b.version &&
    a.heroes.length === b.heroes.length &&
    a.heroes.every((hero, index) => {
      const other = b.heroes[index];
      return (
        hero.heroKey === other.heroKey &&
        hero.mods.length === other.mods.length &&
        hero.mods.every((mod, modIndex) => sameMod(mod, other.mods[modIndex]))
      );
    })
  );
}
