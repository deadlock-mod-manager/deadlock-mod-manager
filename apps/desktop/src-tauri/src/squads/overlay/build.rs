//! Builds a map overlay: an original map VPK repacked with identical entries,
//! plus the cosmetic files of skins and the base game's files that hide the
//! skins mounted at launch.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};

use source2_model::Source2Error;
use source2_model::vpk_extract::{VpkArchive, entry_key};

use super::resolve::Resolved;
use super::{
  SquadsLaunchOnly, SquadsLaunchOnlyFamily, SquadsLaunchOnlyGroup, SquadsOverlayRefusal,
};
use crate::errors::Error;

/// What draws or voices a hero; never scripts, vdata or the rest of panorama.
/// Hero and ability icons that heroes.vdata and abilities.vdata name stay as
/// loaded at startup; other hero images may load lazily and update.
///
/// Sound files swap at map load, but not the sound events naming them:
/// soundsystem.dll reads every `.vsndevts` once, from its manifest, while the
/// game starts.
const COSMETIC_PREFIXES: [&str; 5] = [
  "models/",
  "materials/",
  "particles/",
  "panorama/images/heroes/",
  "sounds/",
];

/// The UI scenes that stage a hero outside a match: the reveal before it, the
/// shop and the postgame portrait. Each panel reads its scene again each time
/// it opens, so a scene packed in the map overlay replaces a skin's. The base
/// game keeps them as loose files beside pak01, not inside it.
pub(super) const SCENE_DIRS: [&str; 3] = [
  "maps/ui/hero_prefabs/",
  "maps/ui/hero_postgame_portrait/",
  "maps/ui/hero_shop/",
];

/// Scenes every hero shares, so two picks may both ship one; `deadpack` is
/// Deadman Danny's.
const SHARED_SCENES: [&str; 2] = ["common.vpk", "default.vpk"];

fn is_shared_scene(key: &str) -> bool {
  is_scene(key)
    && SHARED_SCENES
      .iter()
      .any(|name| key.ends_with(&format!("/{name}")))
}

fn is_scene(key: &str) -> bool {
  SCENE_DIRS.iter().any(|dir| {
    key
      .strip_prefix(dir)
      .is_some_and(|name| !name.contains('/') && name.ends_with(".vpk"))
  })
}

const HERO_IMAGES: &str = "panorama/images/heroes/";
const VERTICAL: &str = "_vertical_psd.vtex_c";
const PORTRAITS: [&str; 5] = [
  VERTICAL,
  "_card_gloat_psd.vtex_c",
  "_card_critical_psd.vtex_c",
  "_mm_psd.vtex_c",
  "_sm_psd.vtex_c",
];
const CARD: &str = "_card_psd.vtex_c";

/// A portrait at the path the game itself loads, which the overlay leaves out
/// unless the player opts in, so the file behind it never changes mid-session;
/// the HUD shows the copies under `squads/` instead. A precaution after a
/// driver crash while the game created a hero card texture from a freed
/// buffer; the cause is not proven.
fn is_native_portrait(key: &str) -> bool {
  key.strip_prefix(HERO_IMAGES).is_some_and(|name| {
    !name.contains('/')
      && (name.ends_with(CARD)
        // Vindicta's minimap icon is `hornet_sm_png`.
        || name.ends_with("_sm_png.vtex_c")
        || PORTRAITS.iter().any(|suffix| name.ends_with(suffix)))
  })
}

/// Image codes that are not their heroes' ids; any other image code is its
/// hero's id, unless it is one of these ids.
/// shortcut: follows heroes.vdata's m_strTopBarVertical; update it if Valve adds
/// a hero with a different image code.
const IMAGE_HEROES: [(&str, &[&str]); 8] = [
  ("bull", &["atlas"]),
  ("sumo", &["dynamo"]),
  ("engineer", &["forge"]),
  ("spectre", &["ghost"]),
  ("digger", &["krill"]),
  ("archer", &["orion"]),
  ("generic", &["targetdummy"]),
  ("kali", &["kali", "viper"]),
];

fn heroes_of(image: &str) -> Vec<&str> {
  match IMAGE_HEROES.iter().find(|(code, _)| *code == image) {
    Some((_, heroes)) => heroes.to_vec(),
    None
      if IMAGE_HEROES
        .iter()
        .any(|(_, heroes)| heroes.contains(&image)) =>
    {
      Vec::new()
    }
    None => vec![image],
  }
}

/// Copies of hero portraits under `panorama/images/squads/g<generation>/`,
/// for the HUD script: destination key to source key, plus the marker. Each
/// hero takes every portrait from the one source shipping its vertical
/// (`sources` maps a key to its pick, or the base game), or none at all.
fn plan_portraits(sources: &BTreeMap<String, usize>, generation: u8) -> BTreeMap<String, String> {
  let dir = format!("panorama/images/squads/g{generation}/");
  let mut copies = BTreeMap::new();
  for (key, source) in sources {
    let Some(image) = key
      .strip_prefix(HERO_IMAGES)
      .and_then(|name| name.strip_suffix(VERTICAL))
      .filter(|image| {
        image
          .bytes()
          .all(|b| b.is_ascii_alphanumeric() || b == b'_')
      })
    else {
      continue;
    };
    for hero in heroes_of(image) {
      if copies.contains_key(&format!("{dir}{hero}{VERTICAL}")) {
        continue;
      }
      for suffix in PORTRAITS {
        let from = format!("{HERO_IMAGES}{image}{suffix}");
        if sources.get(&from) == Some(source) {
          copies.insert(format!("{dir}{hero}{suffix}"), from);
        }
      }
    }
  }
  if let Some(first) = copies.values().next().cloned() {
    copies.insert(format!("{dir}marker_psd.vtex_c"), first);
  }
  copies
}

/// The skin and base-game bytes one overlay may add to its map; the map's own
/// bytes do not count. `pack_directory` holds the whole archive in memory next
/// to a running game: with the hideout's ~300 MB map that peaks under 1 GB.
/// The `tooLarge` refusal text names this cap; changing it needs a
/// `BUILD_VERSION` bump, since refusals are cached by fingerprint.
pub(super) const MAX_SKIN_BYTES: u64 = 512 << 20;

pub(super) enum BuildError {
  Refused(SquadsOverlayRefusal),
  Failed(Error),
}

impl From<Error> for BuildError {
  fn from(error: Error) -> Self {
    Self::Failed(error)
  }
}

fn failed(message: String) -> BuildError {
  BuildError::Failed(Error::InvalidInput(message))
}

/// Keeps an IO cause as `Error::Io`, so the caller can tell a full disk or a
/// locked file from an archive that will never read.
fn failed_with(context: String, error: Source2Error) -> BuildError {
  match error {
    Source2Error::Io(io) => BuildError::Failed(Error::Io(std::io::Error::new(
      io.kind(),
      format!("{context}: {io}"),
    ))),
    other => failed(format!("{context}: {other}")),
  }
}

/// An entry at the root of every overlay DMM packs, so its own files are known
/// without the record.
pub(super) const MARKER: &str = "dmm_squads_overlay.txt";
const MARKER_TEXT: &[u8] = b"Squads next-match skins, written by Deadlock Mod Manager.
";

/// Whether `path` is an overlay DMM packed; false when it cannot be read.
pub(super) fn has_marker(path: &Path) -> bool {
  VpkArchive::open(path).is_ok_and(|archive| archive.entry_size(MARKER).is_some())
}

fn open(path: &Path) -> Result<VpkArchive, BuildError> {
  VpkArchive::open(path)
    .map_err(|error| failed_with(format!("Could not read {}", path.display()), error))
}

/// What becomes of a file a skin ships when another skin takes its hero's
/// place mid-session.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum PathClass {
  /// Read again at map load: the overlay serves the shown skin's copy or the
  /// base game's.
  Overlay,
  /// Read once while the game starts, or never released by the panels that
  /// show it: the hidden skin's copy stays until the game restarts, and the
  /// shown skin's waits for the next launch.
  LaunchOnly,
  /// Never read by the game: readmes and the tools' own output.
  Dead,
}

const TOOL_OUTPUT: [&str; 2] = ["_bakeresourcecache/", "_vrad3/"];

fn is_dead(key: &str) -> bool {
  let extension = Path::new(key)
    .extension()
    .and_then(|extension| extension.to_str())
    .unwrap_or("");
  TOOL_OUTPUT.iter().any(|dir| key.starts_with(dir))
    // Editor caches at the archive's root; `materials/tools/tools_*` is game art.
    || (!key.contains('/') && key.starts_with("tools_"))
    || key == "panorama/image_compiler.vdata_c"
    || extension == "soc"
    || (matches!(extension, "txt" | "md") && !key.starts_with("resource/"))
    // A scene's compiled parts beside its archive; the game reads the archive.
    || SCENE_DIRS.iter().any(|dir| {
      key
        .strip_prefix(dir)
        .is_some_and(|rest| rest.contains('/'))
    })
}

/// Materials a skin's model names outside `materials/`: some compilers write
/// them to `materials2/`, `materials3/` or the archive's root.
fn is_loose_material(key: &str) -> bool {
  match key.split_once('/') {
    Some((folder, _)) => folder
      .strip_prefix("materials")
      .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit())),
    None => key.ends_with(".vmat_c") || key.ends_with(".vtex_c"),
  }
}

/// Textures the model compiler writes for every skin from the same defaults.
/// Their bytes differ between skins, but decoded copies from four mods were
/// pixel-identical (2026-12-12).
const COMPILER_DEFAULTS: [&str; 5] = [
  "materials/default/",
  "materials/abstract/",
  "materials/blends/",
  "materials/concrete/",
  "materials/simple/",
];

fn is_compiler_default(key: &str) -> bool {
  COMPILER_DEFAULTS.iter().any(|dir| key.starts_with(dir))
}

pub(super) fn classify(key: &str) -> PathClass {
  if is_dead(key) {
    PathClass::Dead
  } else if is_scene(key)
    || is_loose_material(key)
    || COSMETIC_PREFIXES
      .iter()
      .any(|prefix| key.starts_with(prefix))
  {
    PathClass::Overlay
  } else {
    PathClass::LaunchOnly
  }
}

/// Names, sizes and times of the base game's loose UI scenes, which a build
/// packs for hidden skins: a patch may change them without touching pak01.
pub(super) fn base_scenes_identity(game_folder: &Path) -> Vec<String> {
  let mut identity = Vec::new();
  for dir in SCENE_DIRS {
    let Ok(entries) = std::fs::read_dir(game_folder.join(dir)) else {
      continue;
    };
    for entry in entries.flatten() {
      let stamp = entry
        .metadata()
        .and_then(|metadata| Ok((metadata.len(), metadata.modified()?)))
        .ok();
      identity.push(format!(
        "{dir}{}:{stamp:?}",
        entry.file_name().to_string_lossy()
      ));
    }
  }
  identity.sort();
  identity
}

/// A built overlay, and the files it cannot change before the game restarts.
pub(super) struct Built {
  pub(super) path: PathBuf,
  pub(super) launch_only: LaunchOnly,
}

/// The files of a swap that only a restart changes.
#[derive(Debug, Default)]
pub(super) struct LaunchOnly {
  /// Files of the hidden skins, which stay.
  pub(super) kept: BTreeSet<String>,
  /// Files of the shown skins, which wait for the next launch.
  pub(super) waiting: BTreeSet<String>,
}

/// Whether the overlay leaves `key` out, so the copy mounted at launch stays.
fn stays_mounted(key: &str, native_cards: bool) -> bool {
  match classify(key) {
    PathClass::LaunchOnly => true,
    // Native portraits only feed the copies under `squads/`.
    PathClass::Overlay => !native_cards && is_native_portrait(key),
    PathClass::Dead => false,
  }
}

fn family(key: &str) -> SquadsLaunchOnlyFamily {
  use SquadsLaunchOnlyFamily as F;
  if key.starts_with("soundevents/") {
    F::SoundEvents
  } else if key.starts_with("sounds/") {
    F::HeardSounds
  } else if key.starts_with("panorama/images/hud/abilities/") {
    F::AbilityIcons
  } else if is_native_portrait(key) {
    F::HeroPortraits
  } else if key.starts_with("resource/localization/") {
    F::HeroText
  } else if key.starts_with("panorama/") {
    F::Interface
  } else if key.starts_with("maps/") || key.starts_with("postprocessing/") {
    F::Scenes
  } else if key.starts_with("scripts/") {
    F::GameData
  } else {
    F::Other
  }
}

fn groups(files: &BTreeSet<String>) -> Vec<SquadsLaunchOnlyGroup> {
  let mut counts = BTreeMap::new();
  for file in files {
    *counts.entry(family(file)).or_insert(0u32) += 1;
  }
  counts
    .into_iter()
    .map(|(family, files)| SquadsLaunchOnlyGroup { family, files })
    .collect()
}

impl LaunchOnly {
  pub(super) fn summary(&self, untracked: Vec<String>) -> SquadsLaunchOnly {
    SquadsLaunchOnly {
      kept: groups(&self.kept),
      waiting: groups(&self.waiting),
      untracked,
    }
  }
}

/// The heroes whose model folders or UI scenes `paks` ship, by enum key.
pub(super) fn heroes_in<'a>(
  paks: impl IntoIterator<Item = &'a PathBuf>,
) -> Result<BTreeSet<&'static str>, BuildError> {
  let mut heroes = BTreeSet::new();
  for pak in paks {
    let paths: Vec<String> = open(pak)?
      .list_entries()
      .iter()
      .map(|entry| entry_key(entry))
      .collect();
    heroes.extend(
      hero_parser::detect_hero_from_paths(&paths)
        .internal_names
        .iter()
        .filter_map(|name| hero_parser::hero_key(name)),
    );
  }
  Ok(heroes)
}

/// What `build_overlay` would leave as it is, read from the archives'
/// directories alone, so it can be shown before any build.
pub(super) fn launch_only(
  resolved: &Resolved,
  native_cards: bool,
) -> Result<LaunchOnly, BuildError> {
  let mut found = LaunchOnly::default();
  for pak in &resolved.hidden {
    for entry in open(pak)?.list_entries() {
      let key = entry_key(&entry);
      // soundsystem.dll keeps every `.vsnd` it has loaded until the game
      // exits, so a hidden skin's line already played keeps its audio though
      // the overlay serves another file.
      let heard_sound = key.starts_with("sounds/") && classify(&key) == PathClass::Overlay;
      if stays_mounted(&key, native_cards) || heard_sound {
        found.kept.insert(key);
      }
    }
  }
  // A pick's sound files reach every line not played yet, so they do not wait.
  for pak in resolved.shown.iter().flatten() {
    for entry in open(pak)?.list_entries() {
      let key = entry_key(&entry);
      if stays_mounted(&key, native_cards) {
        found.waiting.insert(key);
      }
    }
  }
  Ok(found)
}

/// Writes the overlay for the map copy at `original` into `work`, and returns
/// its path. `work` must be outside the game folder: everything is unpacked there.
///
/// `resolved.shown` are shown: one list of VPKs per pick, in the order the game mounts
/// that mod's paks. Within a pick the first VPK shipping a path wins, as the
/// lowest pak does in game (variants of one skin often all ship the model);
/// two picks shipping the same path are refused.
///
/// Every cosmetic path a `resolved.hidden` pak ships that no skin and no map file does
/// gets the base game's file from `vanilla`, which is only opened when there is
/// one, or for a UI scene the loose file beside it; paths the base game lacks
/// are left out. Native portraits, from skins
/// or the base game, only feed the copies unless `native_cards`. Together they
/// may add at most `max_skin_bytes`, with the hero portraits copied under
/// `generation`.
///
/// shortcut: a hidden path that another, still shown mounted pak also ships
/// gets the base game's file too. Leave such paths out if skins sharing
/// files across heroes turn up.
pub(super) fn build_overlay(
  original: &Path,
  resolved: &Resolved,
  vanilla: &Path,
  work: &Path,
  max_skin_bytes: u64,
  generation: u8,
  native_cards: bool,
) -> Result<Built, BuildError> {
  let map = open(original)?;
  let map_entries = map.list_entries();
  let map_keys: HashSet<String> = map_entries.iter().map(|path| entry_key(path)).collect();

  // Every skin is checked from its directory before anything is unpacked.
  let mut skin_keys = HashSet::new();
  let mut skin_bytes = 0u64;
  let mut selections = Vec::new();
  // Per shown or base-game key: its pick (`resolved.shown.len()` for the base game).
  let mut sources = BTreeMap::new();
  // Per shown key: its index in `selections`.
  let mut archive_of = HashMap::new();
  for (pick_index, pick) in resolved.shown.iter().enumerate() {
    let mut pick_keys = HashSet::new();
    for skin in pick {
      let archive = open(skin)?;
      let mut selected = Vec::new();
      for entry in archive.list_entries() {
        let key = entry_key(&entry);
        match classify(&key) {
          PathClass::Overlay => {}
          PathClass::LaunchOnly | PathClass::Dead => continue,
        }
        if map_keys.contains(&key) {
          return Err(BuildError::Refused(SquadsOverlayRefusal::MapOverlap {
            path: key,
          }));
        }
        if !pick_keys.insert(key.clone()) {
          continue;
        }
        if !skin_keys.insert(key.clone()) {
          // Not namespaced by hero, so two picks may share one: the first
          // pick keeps it.
          if is_loose_material(&key) || is_compiler_default(&key) || is_shared_scene(&key) {
            continue;
          }
          return Err(BuildError::Refused(SquadsOverlayRefusal::SkinCollision {
            path: key,
          }));
        }
        sources.insert(key.clone(), pick_index);
        archive_of.insert(key.clone(), selections.len());
        if native_cards || !is_native_portrait(&key) {
          skin_bytes += archive.entry_size(&entry).unwrap_or(0);
          selected.push(entry);
        }
      }
      selections.push((skin, archive, selected));
    }
  }

  let mut backfill = BTreeSet::new();
  for pak in &resolved.hidden {
    for entry in open(pak)?.list_entries() {
      let key = entry_key(&entry);
      if classify(&key) == PathClass::Overlay
        && !skin_keys.contains(&key)
        && !map_keys.contains(&key)
      {
        backfill.insert(key);
      }
    }
  }
  // The base game's scenes are loose files in the game folder.
  let game_folder = vanilla.parent().unwrap_or(Path::new(""));
  let mut base_scenes = Vec::new();
  for key in backfill.iter().filter(|key| is_scene(key)) {
    match std::fs::metadata(game_folder.join(key)) {
      Ok(metadata) => {
        skin_bytes += metadata.len();
        base_scenes.push(key.clone());
      }
      Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
      Err(error) => return Err(Error::from(error).into()),
    }
  }
  backfill.retain(|key| !is_scene(key));
  // Opened per build, not cached: its index takes hundreds of MB next to the game.
  let base_game = if backfill.is_empty() {
    None
  } else {
    Some(open(vanilla)?)
  };
  let mut vanilla_entries = Vec::new();
  if let Some(base_game) = &base_game {
    for key in backfill {
      if let Some(size) = base_game.entry_size(&key) {
        sources.insert(key.clone(), resolved.shown.len());
        if native_cards || !is_native_portrait(&key) {
          skin_bytes += size;
          vanilla_entries.push(key);
        }
      }
    }
  }
  let portraits = plan_portraits(&sources, generation);
  let source_archive = |from: &str| match archive_of.get(from) {
    Some(&index) => Some(&selections[index].1),
    None => base_game.as_ref(),
  };
  for from in portraits.values() {
    skin_bytes += source_archive(from)
      .and_then(|archive| archive.entry_size(from))
      .unwrap_or(0);
  }
  if skin_bytes > max_skin_bytes {
    return Err(BuildError::Refused(SquadsOverlayRefusal::TooLarge));
  }

  let tree = work.join("tree");
  let extracted = map
    .extract_all_to(&tree)
    .map_err(|error| failed_with("Could not unpack the map".into(), error))?;
  if extracted != map_entries.len() || map_keys.len() != map_entries.len() {
    return Err(failed(format!(
      "The map has {} entries but only {extracted} unpack to distinct files",
      map_entries.len()
    )));
  }
  for (skin, archive, selected) in &selections {
    let written = archive
      .extract_entries_to(&tree, selected)
      .map_err(|error| failed_with(format!("Could not unpack {}", skin.display()), error))?;
    if written != selected.len() {
      return Err(failed(format!(
        "{} has entries that cannot be unpacked safely",
        skin.display()
      )));
    }
  }
  if let Some(base_game) = &base_game {
    let written = base_game
      .extract_entries_to(&tree, &vanilla_entries)
      .map_err(|error| failed_with("Could not read the base game's files".into(), error))?;
    if written != vanilla_entries.len() {
      return Err(failed(
        "Some of the base game's files cannot be unpacked safely".into(),
      ));
    }
  }
  for key in &base_scenes {
    let file = tree.join(key);
    if let Some(parent) = file.parent() {
      std::fs::create_dir_all(parent).map_err(Error::from)?;
    }
    std::fs::copy(game_folder.join(key), file).map_err(Error::from)?;
  }
  for (to, from) in &portraits {
    let bytes = source_archive(from)
      .ok_or_else(|| failed(format!("No archive ships {from}")))?
      .extract_entry(from)
      .map_err(|error| failed_with(format!("Could not read {from}"), error))?;
    let file = tree.join(to);
    if let Some(parent) = file.parent() {
      std::fs::create_dir_all(parent).map_err(Error::from)?;
    }
    std::fs::write(file, bytes).map_err(Error::from)?;
  }
  std::fs::write(tree.join(MARKER), MARKER_TEXT).map_err(Error::from)?;
  let shipped: usize = selections
    .iter()
    .map(|(_, _, selected)| selected.len())
    .sum();
  // Packing holds the whole archive in memory; the skins' and pak01's indexes need not stay beside it.
  drop(selections);
  drop(base_game);

  let output = work.join("overlay.vpk");
  let expected =
    map_entries.len() + shipped + vanilla_entries.len() + base_scenes.len() + portraits.len() + 1;
  let packed_count = vpkmanager::pack_directory(&tree, &output).map_err(|error| match error {
    vpkmanager::VpkManagerError::Io(io) => BuildError::Failed(Error::Io(io)),
    other => failed(format!("Could not pack the overlay: {other}")),
  })?;
  if packed_count != expected {
    return Err(failed(format!(
      "Packed {packed_count} files, expected {expected}"
    )));
  }
  // The unpacked copy of a map is as large as the map; only the archive is needed now.
  let _ = std::fs::remove_dir_all(&tree);
  verify_map_entries(&map, &map_entries, &output)?;
  Ok(Built {
    path: output,
    launch_only: launch_only(resolved, native_cards)?,
  })
}

/// `pack_directory` lowercases paths and rejects extension-less files, so every
/// map entry is read back from the packed file and compared byte for byte.
fn verify_map_entries(
  map: &VpkArchive,
  entries: &[String],
  packed: &Path,
) -> Result<(), BuildError> {
  let packed = open(packed)?;
  for entry in entries {
    let original = map
      .extract_entry(entry)
      .map_err(|error| failed_with(format!("Could not read map entry {entry}"), error))?;
    let repacked = packed
      .extract_entry(entry)
      .map_err(|error| failed_with(format!("Map entry {entry} is missing after packing"), error))?;
    if original != repacked {
      return Err(failed(format!("Map entry {entry} changed while packing")));
    }
  }
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;

  const GAME: &str = r"C:\Program Files (x86)\Steam\steamapps\common\Deadlock\game\citadel";

  /// Reads the installed game's pak01 and start.vpk; writes only to a temp
  /// folder. A hidden pak shipping one hero model gets the base game's bytes.
  #[test]
  #[ignore = "reads the installed game"]
  fn real_pak01_backfills_a_hero_model() {
    let vanilla = Path::new(GAME).join("pak01_dir.vpk");
    let pak01 = open(&vanilla).ok().unwrap();
    let path = pak01
      .list_entries()
      .into_iter()
      .find(|entry| entry_key(entry).starts_with("models/heroes"))
      .unwrap();
    let bytes = pak01.extract_entry(&path).unwrap();
    drop(pak01);

    let work = tempfile::tempdir().unwrap();
    let copy = work.path().join("original.vpk");
    std::fs::copy(Path::new(GAME).join("maps").join("start.vpk"), &copy).unwrap();
    let tree = work.path().join("hidden");
    let file = tree.join(&path);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(&file, b"a skin").unwrap();
    let hidden = work.path().join("hidden.vpk");
    vpkmanager::pack_directory(&tree, &hidden).unwrap();

    let packed = match build_overlay(
      &copy,
      &Resolved {
        shown: Vec::new(),
        hidden: vec![hidden],
      },
      &vanilla,
      work.path(),
      MAX_SKIN_BYTES,
      0,
      false,
    ) {
      Ok(built) => built.path,
      Err(BuildError::Refused(reason)) => panic!("refused: {reason:?}"),
      Err(BuildError::Failed(error)) => panic!("failed: {error}"),
    };
    println!("{path}: {} bytes from pak01", bytes.len());
    assert_eq!(
      open(&packed).ok().unwrap().extract_entry(&path).unwrap(),
      bytes
    );
  }

  /// Builds an overlay of the installed game's map, read in place; writes only
  /// to a temp folder.
  fn round_trip(map: &str) {
    let original = Path::new(GAME).join("maps").join(map);
    let work = tempfile::tempdir().unwrap();
    let entries = open(&original).ok().unwrap().list_entries();
    let uppercase = entries
      .iter()
      .filter(|entry| entry.chars().any(|c| c.is_ascii_uppercase()))
      .count();
    let no_extension = entries
      .iter()
      .filter(|entry| Path::new(entry.as_str()).extension().is_none())
      .count();
    let cosmetic = entries
      .iter()
      .filter(|entry| classify(&entry_key(entry)) == PathClass::Overlay)
      .count();
    println!(
      "{map}: {} entries, {uppercase} with uppercase, {no_extension} without extension, {cosmetic} cosmetic",
      entries.len()
    );

    let started = std::time::Instant::now();
    let packed = match build_overlay(
      &original,
      &Resolved::default(),
      Path::new(""),
      work.path(),
      MAX_SKIN_BYTES,
      0,
      false,
    ) {
      Ok(built) => built.path,
      Err(BuildError::Refused(reason)) => panic!("refused: {reason:?}"),
      Err(BuildError::Failed(error)) => panic!("failed: {error}"),
    };
    println!(
      "{map}: built and verified in {:.1}s, {} bytes from {} bytes",
      started.elapsed().as_secs_f64(),
      std::fs::metadata(&packed).unwrap().len(),
      std::fs::metadata(&original).unwrap().len()
    );
    assert_eq!(
      open(&packed).ok().unwrap().list_entries().len(),
      entries.len() + 1
    );
  }

  #[test]
  #[ignore = "reads the installed game"]
  fn real_start_vpk_round_trips_byte_identical() {
    round_trip("start.vpk");
  }

  /// About 1 GB of memory at its peak: run it alone.
  #[test]
  #[ignore = "reads the installed game"]
  fn real_dl_hideout_vpk_round_trips_byte_identical() {
    round_trip("dl_hideout.vpk");
  }

  /// About 1 GB of memory at its peak: run it alone.
  #[test]
  #[ignore = "reads the installed game"]
  fn real_new_player_basics_vpk_round_trips_byte_identical() {
    round_trip("new_player_basics.vpk");
  }
}
