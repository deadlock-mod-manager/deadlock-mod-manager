//! File-level conflict detection between the enabled mods of a profile.
//!
//! Two mods conflict when their VPKs ship the same entry path with different
//! contents. The engine resolves each path from the first VPK that provides it:
//! shard search paths are registered in ascending order in `gameinfo.gi`, and
//! inside a shard `pak01_dir.vpk` is mounted before `pak02_dir.vpk`. So the
//! mod with the lowest `(shard, pak number)` wins every file it shares.
//!
//! Only VPK directory trees are read, never file data, and parsed trees are
//! cached per VPK path until another file takes that path or the file changes.

use crate::errors::Error;
use crate::mod_manager::shard::{ProfileBase, ShardLocator};
use crate::mod_manager::vpk_manager::VpkManager;
use crate::mod_manager::vpk_manifest::ProfileVpkManifest;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::SystemTime;
use ts_rs::TS;
use vpk_parser::VpkParser;

const IGNORES_FILENAME: &str = ".dmm-conflicts.json";
pub(crate) const IGNORES_TEMP_FILENAME: &str = ".dmm-conflicts.json.tmp";

/// How badly a shared file is likely to break the losing mod.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum ConflictSeverity {
  Low,
  Normal,
  /// Model swaps: the losing mod's model never loads, and usually the rest of
  /// that mod looks broken without it.
  Critical,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, rename_all = "camelCase")]
#[serde(rename_all = "camelCase")]
pub struct ConflictFile {
  pub path: String,
  pub severity: ConflictSeverity,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum ConflictIgnoreReason {
  /// The pair itself was ignored.
  Pair,
  /// One of the two mods is ignored everywhere.
  Mod,
  /// These files were ignored one by one; the pair's other shared files
  /// still count.
  Files,
}

/// Two enabled mods that ship at least one identical path with different contents.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, rename_all = "camelCase")]
#[serde(rename_all = "camelCase")]
pub struct ModConflict {
  /// Mod that loads first and therefore provides every shared file in game.
  pub winner: String,
  pub loser: String,
  /// Highest severity among `files`.
  pub severity: ConflictSeverity,
  /// Shared files this entry covers, most severe first: those that still
  /// count, or for an ignored entry those its ignore hides.
  pub files: Vec<ConflictFile>,
  #[ts(optional)]
  #[serde(skip_serializing_if = "Option::is_none")]
  pub ignore_reason: Option<ConflictIgnoreReason>,
}

/// Per-profile conflict ignores, keyed by manifest mod id (the remote id).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, rename_all = "camelCase")]
#[serde(rename_all = "camelCase")]
pub struct ConflictIgnores {
  /// Ignored pairs, as [`pair_key`]s.
  #[serde(default)]
  pub pairs: BTreeSet<String>,
  /// Files ignored for one pair only, keyed by [`pair_key`].
  #[serde(default)]
  pub pair_files: BTreeMap<String, BTreeSet<String>>,
  /// Mods whose conflicts are all ignored.
  #[serde(default)]
  pub mods: BTreeSet<String>,
}

#[derive(Debug, Clone, Deserialize, TS)]
#[ts(export, rename_all = "camelCase", tag = "type")]
#[serde(rename_all = "camelCase", tag = "type")]
pub enum ConflictIgnoreAction {
  #[serde(rename_all = "camelCase")]
  #[ts(rename_all = "camelCase")]
  IgnorePair {
    mod_a: String,
    mod_b: String,
  },
  /// Restores the pair and every file ignored for it alone.
  #[serde(rename_all = "camelCase")]
  #[ts(rename_all = "camelCase")]
  UnignorePair {
    mod_a: String,
    mod_b: String,
  },
  #[serde(rename_all = "camelCase")]
  #[ts(rename_all = "camelCase")]
  IgnorePairFile {
    mod_a: String,
    mod_b: String,
    path: String,
  },
  #[serde(rename_all = "camelCase")]
  #[ts(rename_all = "camelCase")]
  IgnoreMod {
    mod_id: String,
  },
  #[serde(rename_all = "camelCase")]
  #[ts(rename_all = "camelCase")]
  UnignoreMod {
    mod_id: String,
  },
  ClearAll,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, rename_all = "camelCase")]
#[serde(rename_all = "camelCase")]
pub struct ProfileConflicts {
  pub conflicts: Vec<ModConflict>,
  /// Conflicts hidden by an ignore, so they can be restored. A partly ignored
  /// pair is in both lists, each with its own files.
  pub ignored: Vec<ModConflict>,
  pub ignores: ConflictIgnores,
}

/// Order-independent key for a pair of mods.
pub fn pair_key(mod_a: &str, mod_b: &str) -> String {
  if mod_a <= mod_b {
    format!("{mod_a}::{mod_b}")
  } else {
    format!("{mod_b}::{mod_a}")
  }
}

impl ConflictIgnores {
  pub fn apply(&mut self, action: ConflictIgnoreAction) {
    match action {
      ConflictIgnoreAction::IgnorePair { mod_a, mod_b } => {
        self.pairs.insert(pair_key(&mod_a, &mod_b));
      }
      ConflictIgnoreAction::UnignorePair { mod_a, mod_b } => {
        let key = pair_key(&mod_a, &mod_b);
        self.pairs.remove(&key);
        self.pair_files.remove(&key);
      }
      ConflictIgnoreAction::IgnorePairFile { mod_a, mod_b, path } => {
        self
          .pair_files
          .entry(pair_key(&mod_a, &mod_b))
          .or_default()
          .insert(normalize_entry_path(&path));
      }
      ConflictIgnoreAction::IgnoreMod { mod_id } => {
        self.mods.insert(mod_id);
      }
      ConflictIgnoreAction::UnignoreMod { mod_id } => {
        self.mods.remove(&mod_id);
      }
      ConflictIgnoreAction::ClearAll => *self = Self::default(),
    }
  }

  /// Read a profile's ignores. A missing file means nothing is ignored.
  pub fn load(base: &Path) -> Result<Self, Error> {
    let path = base.join(IGNORES_FILENAME);
    match fs::read_to_string(&path) {
      Ok(json) => serde_json::from_str(&json).map_err(|e| {
        Error::InvalidInput(format!(
          "Failed to parse conflict ignores at {}: {e}",
          path.display()
        ))
      }),
      Err(err) if err.kind() == ErrorKind::NotFound => Ok(Self::default()),
      Err(err) => Err(err.into()),
    }
  }

  pub fn save(&self, base: &Path) -> Result<(), Error> {
    fs::create_dir_all(base)?;
    let path = base.join(IGNORES_FILENAME);
    let temp_path = base.join(IGNORES_TEMP_FILENAME);
    let json = serde_json::to_string_pretty(self).map_err(|e| {
      Error::InvalidInput(format!(
        "Failed to serialize conflict ignores at {}: {e}",
        path.display()
      ))
    })?;
    fs::write(&temp_path, json)?;
    if let Err(err) = fs::rename(&temp_path, &path) {
      if err.kind() != ErrorKind::AlreadyExists {
        return Err(err.into());
      }
      fs::remove_file(&path)?;
      fs::rename(&temp_path, &path)?;
    }
    Ok(())
  }
}

/// Load order position of a mod: the lowest `(shard, pak number)` it occupies.
type LoadRank = (u32, u32);

/// One enabled mod's merged directory tree, as input to [`find_conflicts`].
struct ModEntries {
  mod_id: String,
  rank: LoadRank,
  /// Normalized entry path -> CRC32 of its contents.
  files: HashMap<String, String>,
}

fn normalize_entry_path(path: &str) -> String {
  path.trim().replace('\\', "/").to_lowercase()
}

/// Files every packed mod tends to carry, which say nothing about what the
/// mod changes in game.
fn is_noise_file(path: &str) -> bool {
  const NOISE_NAMES: &[&str] = &["addoninfo.txt", "modinfo.json"];
  const NOISE_DOC_STEMS: &[&str] = &["readme", "license", "credits", "changelog", "info"];

  let filename = path.rsplit('/').next().unwrap_or(path);
  if NOISE_NAMES.contains(&filename) {
    return true;
  }
  if let Some((stem, ext)) = filename.rsplit_once('.')
    && matches!(ext, "txt" | "md")
    && NOISE_DOC_STEMS.contains(&stem)
  {
    return true;
  }
  // Compiler output bundled with any panorama mod, and fallback textures some
  // packers add to every VPK.
  path == "panorama/image_compiler.vdata_c" || path.starts_with("materials/default/default_")
}

fn severity_of(path: &str) -> ConflictSeverity {
  let ext = path.rsplit_once('.').map(|(_, ext)| ext).unwrap_or("");
  match ext {
    "vmdl_c" => ConflictSeverity::Critical,
    "vmat_c" | "vtex_c" | "vpcf_c" | "vanim_c" | "vanmgrph_c" | "vnmgraph_c" => {
      ConflictSeverity::Normal
    }
    _ => ConflictSeverity::Low,
  }
}

/// Find every pair of mods that ship the same path with different contents,
/// then split them into active and ignored conflicts.
fn find_conflicts(mods: &[ModEntries], ignores: &ConflictIgnores) -> ProfileConflicts {
  let mut owners: HashMap<&str, Vec<(usize, &str)>> = HashMap::new();
  for (index, entries) in mods.iter().enumerate() {
    for (path, crc) in &entries.files {
      if !is_noise_file(path) {
        owners.entry(path).or_default().push((index, crc));
      }
    }
  }

  let mut shared: BTreeMap<(usize, usize), Vec<&str>> = BTreeMap::new();
  for (path, providers) in &owners {
    for (i, (index_a, crc_a)) in providers.iter().enumerate() {
      for (index_b, crc_b) in &providers[i + 1..] {
        // Byte-identical files look the same whichever mod wins.
        if crc_a == crc_b {
          continue;
        }
        let pair = if index_a < index_b {
          (*index_a, *index_b)
        } else {
          (*index_b, *index_a)
        };
        shared.entry(pair).or_default().push(path);
      }
    }
  }

  let mut result = ProfileConflicts {
    conflicts: Vec::new(),
    ignored: Vec::new(),
    ignores: ignores.clone(),
  };

  for ((index_a, index_b), paths) in shared {
    let (winner, loser) = if mods[index_a].rank <= mods[index_b].rank {
      (&mods[index_a], &mods[index_b])
    } else {
      (&mods[index_b], &mods[index_a])
    };
    let key = pair_key(&winner.mod_id, &loser.mod_id);
    let conflict = |paths: Vec<&str>, ignore_reason| {
      let mut files: Vec<ConflictFile> = paths
        .into_iter()
        .map(|path| ConflictFile {
          path: path.to_string(),
          severity: severity_of(path),
        })
        .collect();
      sort_files(&mut files);
      ModConflict {
        winner: winner.mod_id.clone(),
        loser: loser.mod_id.clone(),
        severity: files
          .iter()
          .map(|file| file.severity)
          .max()
          .unwrap_or(ConflictSeverity::Low),
        files,
        ignore_reason,
      }
    };

    // A pair or mod ignore lists every shared file so the user knows what
    // restoring brings back.
    let pair_reason = if ignores.pairs.contains(&key) {
      Some(ConflictIgnoreReason::Pair)
    } else if ignores.mods.contains(&winner.mod_id) || ignores.mods.contains(&loser.mod_id) {
      Some(ConflictIgnoreReason::Mod)
    } else {
      None
    };
    if pair_reason.is_some() {
      result.ignored.push(conflict(paths, pair_reason));
      continue;
    }

    // Otherwise the files ignored one by one are listed apart from the ones
    // that still count, so a partly ignored pair can be restored too.
    let ignored_files = ignores.pair_files.get(&key);
    let (ignored, active): (Vec<&str>, Vec<&str>) = paths
      .into_iter()
      .partition(|path| ignored_files.is_some_and(|files| files.contains(*path)));
    if !active.is_empty() {
      result.conflicts.push(conflict(active, None));
    }
    if !ignored.is_empty() {
      result
        .ignored
        .push(conflict(ignored, Some(ConflictIgnoreReason::Files)));
    }
  }

  let by_severity = |a: &ModConflict, b: &ModConflict| {
    b.severity
      .cmp(&a.severity)
      .then_with(|| b.files.len().cmp(&a.files.len()))
      .then_with(|| a.winner.cmp(&b.winner))
      .then_with(|| a.loser.cmp(&b.loser))
  };
  result.conflicts.sort_by(by_severity);
  result.ignored.sort_by(by_severity);
  result
}

fn sort_files(files: &mut [ConflictFile]) {
  files.sort_by(|a, b| {
    b.severity
      .cmp(&a.severity)
      .then_with(|| a.path.cmp(&b.path))
  });
}

/// What tells one VPK at a path from the next. Mods trade pak names, and two
/// skins unpacked together can share a size and mtime, so the file's own id is
/// part of it: a rename keeps the id.
#[derive(PartialEq, Eq)]
struct TreeStamp {
  file_id: (u64, u64),
  modified: Option<SystemTime>,
  size: u64,
}

impl TreeStamp {
  fn read(path: &Path) -> std::io::Result<Self> {
    let file = fs::File::open(path)?;
    let metadata = file.metadata()?;
    Ok(Self {
      file_id: file_id(&file)?,
      modified: metadata.modified().ok(),
      size: metadata.len(),
    })
  }
}

/// Volume and file number.
#[cfg(windows)]
fn file_id(file: &fs::File) -> std::io::Result<(u64, u64)> {
  use std::os::windows::io::AsRawHandle;
  use windows::Win32::Foundation::HANDLE;
  use windows::Win32::Storage::FileSystem::{
    BY_HANDLE_FILE_INFORMATION, GetFileInformationByHandle,
  };

  let mut info = BY_HANDLE_FILE_INFORMATION::default();
  // SAFETY: `file` keeps the handle open and `info` outlives the call.
  unsafe { GetFileInformationByHandle(HANDLE(file.as_raw_handle()), &mut info) }?;
  Ok((
    u64::from(info.dwVolumeSerialNumber),
    (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow),
  ))
}

/// Volume and file number.
#[cfg(unix)]
fn file_id(file: &fs::File) -> std::io::Result<(u64, u64)> {
  use std::os::unix::fs::MetadataExt;

  let metadata = file.metadata()?;
  Ok((metadata.dev(), metadata.ino()))
}

/// A parsed directory tree, valid while its VPK's stamp is unchanged.
struct CachedTree {
  stamp: TreeStamp,
  files: Arc<Vec<(String, String)>>,
}

static TREE_CACHE: LazyLock<Mutex<HashMap<PathBuf, CachedTree>>> =
  LazyLock::new(|| Mutex::new(HashMap::new()));

fn read_tree(vpk_path: &Path) -> Result<Arc<Vec<(String, String)>>, Error> {
  let stamp = TreeStamp::read(vpk_path)?;

  if let Some(cached) = TREE_CACHE.lock().unwrap().get(vpk_path)
    && cached.stamp == stamp
  {
    return Ok(Arc::clone(&cached.files));
  }

  let files: Arc<Vec<(String, String)>> = Arc::new(
    VpkParser::parse_directory_from_file(vpk_path)
      .map_err(|e| {
        Error::InvalidInput(format!(
          "Failed to read VPK directory {}: {e}",
          vpk_path.display()
        ))
      })?
      .into_iter()
      .map(|entry| (normalize_entry_path(&entry.full_path), entry.crc32_hex))
      .collect(),
  );
  TREE_CACHE.lock().unwrap().insert(
    vpk_path.to_path_buf(),
    CachedTree {
      stamp,
      files: Arc::clone(&files),
    },
  );
  Ok(files)
}

/// Check only the selected archives before activation. Any mod sharing a model
/// conflicts; a mod in `same_hero` conflicts on any other file as well. Ignores
/// hide review noise; they must not authorize replacing another skin's files.
pub(crate) fn activation_conflicts(
  base: &ProfileBase,
  manifest: &ProfileVpkManifest,
  mod_id: &str,
  selected_vpks: &[String],
  same_hero: &[String],
) -> Result<Vec<String>, Error> {
  let mut enabled: Vec<_> = manifest
    .mods
    .iter()
    .filter(|(id, entry)| *id != mod_id && entry.enabled)
    .collect();
  if enabled.is_empty() {
    return Ok(Vec::new());
  }
  let is_model = |path: &str| severity_of(path) == ConflictSeverity::Critical;
  let mut files = HashMap::new();
  for name in selected_vpks {
    for (path, crc) in read_tree(&base.join(name))?.iter() {
      if !is_noise_file(path) {
        files.entry(path.clone()).or_insert_with(|| crc.clone());
      }
    }
  }
  if !files.keys().any(|path| is_model(path)) {
    enabled.retain(|(id, _)| same_hero.contains(id));
  }
  let mut conflicts = Vec::new();
  for (id, entry) in enabled {
    let compares_all_files = same_hero.contains(id);
    let mut seen = HashSet::new();
    for vpk in entry.file_paths(base) {
      let tree = match read_tree(&vpk) {
        Ok(tree) => tree,
        // Missing archives cannot load; launch validation reports them separately.
        Err(Error::Io(error)) if error.kind() == std::io::ErrorKind::NotFound => continue,
        Err(error) => {
          log::warn!("Skipping unreadable VPK {}: {error}", vpk.display());
          continue;
        }
      };
      if tree.iter().any(|(path, crc)| {
        (compares_all_files || is_model(path))
          && files
            .get(path)
            .is_some_and(|other| seen.insert(path.clone()) && other != crc)
      }) {
        conflicts.push(id.clone());
        break;
      }
    }
  }
  conflicts.sort();
  Ok(conflicts)
}

/// What in a profile ships one entry: enabled mods, and mounted VPKs no mod owns.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct ModsShippingEntry {
  /// Mod ids, sorted.
  pub mods: Vec<String>,
  /// Sorted by their wire form.
  #[ts(type = "Array<string>")]
  pub unmanaged: Vec<ShardLocator>,
}

/// Enabled mods of the profile, other than `except`, whose VPKs ship `entry`,
/// and mounted VPKs no mod owns that ship it. Ignored conflicts still count:
/// this asks what loads, not what to review. A VPK that can't be read is
/// skipped and logged.
pub(crate) fn enabled_mods_shipping(
  base: &ProfileBase,
  entry: &str,
  except: Option<&str>,
) -> Result<ModsShippingEntry, Error> {
  let entry = normalize_entry_path(entry);
  let ships = |vpk: &Path| match read_tree(vpk) {
    Ok(tree) => tree.iter().any(|(path, _)| *path == entry),
    // Missing archives cannot load; launch validation reports them separately.
    Err(Error::Io(error)) if error.kind() == ErrorKind::NotFound => false,
    Err(error) => {
      log::warn!("Skipping unreadable VPK {}: {error}", vpk.display());
      false
    }
  };
  let manifest = ProfileVpkManifest::load(base)?;
  let mut mods = Vec::new();
  let mut owned = HashSet::new();
  for (id, mod_entry) in &manifest.mods {
    let paths = mod_entry.file_paths(base);
    owned.extend(paths.iter().cloned());
    if mod_entry.enabled && except != Some(id.as_str()) && paths.iter().any(|vpk| ships(vpk)) {
      mods.push(id.clone());
    }
  }
  mods.sort();

  let mut unmanaged = Vec::new();
  for (shard, dir) in base.existing_shards() {
    let items = match fs::read_dir(&dir) {
      Ok(items) => items,
      Err(error) => {
        log::warn!(
          "Skipping unreadable addons folder {}: {error}",
          dir.display()
        );
        continue;
      }
    };
    for path in items.filter_map(|item| item.ok().map(|item| item.path())) {
      let Some(filename) = path.file_name().and_then(|name| name.to_str()) else {
        continue;
      };
      if VpkManager::enabled_vpk_number(filename).is_some()
        && !owned.contains(&path)
        && path.is_file()
        && ships(&path)
      {
        unmanaged.push(ShardLocator::new(shard, filename));
      }
    }
  }
  unmanaged.sort_by_cached_key(ShardLocator::to_wire);
  Ok(ModsShippingEntry { mods, unmanaged })
}

/// Read the enabled mods of a profile and find their conflicts.
pub fn detect_profile_conflicts(base: &ProfileBase) -> Result<ProfileConflicts, Error> {
  let manifest = ProfileVpkManifest::load(base)?;
  let ignores = ConflictIgnores::load(base)?;

  let mut mods = Vec::new();
  let mut scanned = HashSet::new();
  for (mod_id, entry) in &manifest.mods {
    if !entry.enabled || entry.current_vpks.is_empty() {
      continue;
    }
    let pak = entry
      .current_vpks
      .iter()
      .filter_map(|name| {
        let filename = Path::new(name).file_name()?.to_str()?;
        VpkManager::enabled_vpk_number(filename)
      })
      .min()
      .unwrap_or(u32::MAX);

    let mut files = HashMap::new();
    for vpk_path in entry.file_paths(base) {
      scanned.insert(vpk_path.clone());
      // A VPK can vanish or be half-written during a concurrent operation;
      // skipping it only hides its conflicts until the next scan.
      match read_tree(&vpk_path) {
        Ok(tree) => {
          for (path, crc) in tree.iter() {
            files.entry(path.clone()).or_insert_with(|| crc.clone());
          }
        }
        Err(err) => log::warn!("Skipping {} in conflict scan: {err}", vpk_path.display()),
      }
    }

    mods.push(ModEntries {
      mod_id: mod_id.clone(),
      rank: (entry.shard.get(), pak),
      files,
    });
  }

  // Reordering renames paks and only the active profile is scanned, so keep
  // just the trees this scan used instead of growing with every old path.
  TREE_CACHE
    .lock()
    .unwrap()
    .retain(|path, _| scanned.contains(path));

  Ok(find_conflicts(&mods, &ignores))
}

/// Apply ignore changes to a profile with a single write.
pub fn update_profile_conflict_ignores(
  base: &ProfileBase,
  actions: Vec<ConflictIgnoreAction>,
) -> Result<(), Error> {
  let mut ignores = ConflictIgnores::load(base)?;
  for action in actions {
    ignores.apply(action);
  }
  ignores.save(base)
}

#[cfg(test)]
mod tests;
