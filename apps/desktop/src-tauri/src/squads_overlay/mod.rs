//! Squads hot swap: friends' skins and the player's own picks, which the
//! running game picks up on its next match.
//!
//! The game opens map VPKs by name on every world load and searches the mounted
//! addons folder before `citadel/maps`, so `<profile addons>/maps/start.vpk`
//! holding the original map plus skin files applies the skins without a
//! restart. Addon paks, by contrast, are only read at startup.
//!
//! `start.vpk` loads with every match and is free in the hideout;
//! `dl_hideout.vpk` is held open in the hideout and free during a match. Each
//! is built once its skins change and kept beside the record until its
//! destination is free.
//!
//! These commands run while the game runs, so they bypass the game guard; path
//! confinement is their protection. They take no path from the webview, and
//! only ever write or delete `<addons>[/profile_*]/maps/{start,dl_hideout}.vpk`
//! and their temp file. Deletion and overwriting are further limited to files
//! DMM wrote: an overlay carries DMM's marker entry.
//!
//! A skin pak mounted at launch cannot be unmounted. The overlay hides one by
//! shipping the game's own file, read from pak01, for every cosmetic path the
//! mounted pak ships and the new skin does not; the map file wins over addons.

mod build;
mod probe;
mod space;

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::Manager;
use ts_rs::TS;

use crate::app_runtime::AppHandle;
use crate::commands::mod_interchange::format::sha256_file;
use crate::commands::state::MANAGER;
use crate::errors::Error;
use crate::mod_manager::ModManager;
use crate::mod_manager::file_tree::is_plain_vpk_name;
use crate::mod_manager::shard::ProfileBase;
use crate::mod_manager::vpk_manager::VpkManager;
use crate::mod_manager::vpk_manifest::ProfileVpkManifest;
use build::BuildError;
use probe::in_use;
use space::SpaceProbe;

const RECORD_FILE: &str = "squads-overlay.json";
const OVERLAY_DIR: &str = "maps";
/// Not a `.vpk` name, so the addons watcher only sees the final rename.
const TEMP_FILE: &str = ".dmm-squads-overlay.tmp";
/// Beside the record, outside the game folder: builds unpack there.
const WORK_DIR: &str = "squads-overlay-work";
const WORK_PREFIX: &str = "build-";
/// A built overlay waiting for its destination, beside the build folders.
const PENDING_PREFIX: &str = "pending-";
/// Bump when the build changes, so existing overlays are rebuilt.
const BUILD_VERSION: u32 = 9;
/// The HUD script looks for portraits in `g0` to `g63`.
const GENERATIONS: u8 = 64;

/// One overlay operation at a time: the reception poll, launch and the
/// settings toggle can all reach these files.
static OVERLAY_LOCK: Mutex<()> = Mutex::new(());

/// The last outcome logged per map file, so a wait the reception poll and the
/// hideout retry repeat is logged once.
static LOGGED: Mutex<BTreeMap<&'static str, String>> = Mutex::new(BTreeMap::new());

/// Logs `outcome` for `subject`, a map file or the removal, unless it was the last one logged.
fn log_outcome(subject: &'static str, outcome: &str) {
  let mut logged = LOGGED
    .lock()
    .unwrap_or_else(std::sync::PoisonError::into_inner);
  if logged.get(subject).map(String::as_str) != Some(outcome) {
    log::info!("Squads overlay {subject} {outcome}");
    logged.insert(subject, outcome.to_string());
  }
}

/// A later outcome of `subject` is logged even when it repeats an earlier one.
fn forget_logged(subject: &'static str) {
  LOGGED
    .lock()
    .unwrap_or_else(std::sync::PoisonError::into_inner)
    .remove(subject);
}

const REMOVAL: &str = "removal";

/// The matchmaking guard retries a failed removal every few hundred
/// milliseconds; a failure that lasts is logged this often.
const FAILURE_LOG_EVERY: std::time::Duration = std::time::Duration::from_secs(30);

static PATH_FAILURE_LOGGED: Mutex<Option<std::time::Instant>> = Mutex::new(None);
static GUARD_FAILURE_LOGGED: Mutex<Option<std::time::Instant>> = Mutex::new(None);

fn failure_log_due(last: Option<std::time::Instant>, now: std::time::Instant) -> bool {
  last.is_none_or(|at| now.duration_since(at) >= FAILURE_LOG_EVERY)
}

/// Whether a failure may be logged now, taking the slot when it may.
fn take_failure_log(slot: &Mutex<Option<std::time::Instant>>) -> bool {
  let mut last = slot
    .lock()
    .unwrap_or_else(std::sync::PoisonError::into_inner);
  let now = std::time::Instant::now();
  let due = failure_log_due(*last, now);
  if due {
    *last = Some(now);
  }
  due
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum SquadsOverlayMap {
  /// Loaded at the start of every match.
  Start,
  /// The hideout, about 300 MB. Never `dl_midtown.vpk`, the match map.
  DlHideout,
}

impl SquadsOverlayMap {
  const ALL: [Self; 2] = [Self::Start, Self::DlHideout];

  fn file_name(self) -> &'static str {
    match self {
      Self::Start => "start.vpk",
      Self::DlHideout => "dl_hideout.vpk",
    }
  }

  fn of_path(path: &Path) -> Option<Self> {
    let name = path.file_name()?.to_str()?;
    Self::ALL.into_iter().find(|map| map.file_name() == name)
  }
}

/// A skin to show: an installed or downloaded mod of the active profile.
#[derive(Debug, Clone, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SquadsOverlaySkin {
  pub mod_id: String,
  /// For a downloaded mod with several VPKs, the file-tree names to use, as
  /// `install_mod` would select them. Empty uses all. Ignored once installed.
  #[serde(default)]
  pub vpk_names: Vec<String>,
}

/// Where a skin's VPKs are found, as the overlay reads them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum SquadsSkinSource {
  /// Enabled in the profile the game mounted: on screen since launch.
  Mounted,
  /// Downloaded or disabled, in that profile's folder.
  Profile,
  /// Only in DMM's mod library.
  Library,
  /// Cannot show without installing it: files missing, an archive not
  /// unpacked yet, or a file pick that matches no single VPK.
  Unavailable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SquadsSwappableSkin {
  pub mod_id: String,
  pub source: SquadsSkinSource,
}

/// What one overlay shows, and the mounted mods whose cosmetic files it hides.
#[derive(Clone, Copy)]
struct Wanted<'a> {
  skins: &'a [SquadsOverlaySkin],
  hidden: &'a [String],
}

impl Wanted<'_> {
  fn is_empty(&self) -> bool {
    self.skins.is_empty() && self.hidden.is_empty()
  }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(
  tag = "kind",
  rename_all = "camelCase",
  rename_all_fields = "camelCase"
)]
pub enum SquadsOverlayRefusal {
  /// A skin file has the same path as a file of the map.
  MapOverlap {
    path: String,
  },
  /// Two picks ship the same file.
  SkinCollision {
    path: String,
  },
  /// The mod's VPKs are neither in the profile folder nor ready in the mod
  /// library.
  MissingSkin {
    mod_id: String,
  },
  /// The game's map changed while the overlay was built.
  OriginalChanged,
  /// A file DMM did not write is where the overlay goes; it is left alone.
  ForeignFile,
  /// The game did not mount the default profile or a `profile_*` folder.
  UnsupportedProfile,
  /// Only Windows can tell whether the game holds an overlay file open.
  UnsupportedPlatform,
  GameNotRunning,
  /// The matchmaking guard holds the skins out until back in the hideout.
  Matchmaking,
  TooLarge,
  /// A volume lacks the free space the copies of a build and its install
  /// need at once.
  LowDiskSpace {
    #[ts(type = "number")]
    needed: u64,
    #[ts(type = "number")]
    available: u64,
  },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum SquadsOverlayOutcome {
  Applied,
  Unchanged,
  /// The game holds the file open; retry later. start.vpk is free in the
  /// hideout, dl_hideout.vpk during a match.
  Deferred,
  Refused {
    reason: SquadsOverlayRefusal,
  },
  Removed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SquadsOverlayStatus {
  pub installed: bool,
  /// An installed overlay was built from a map the game no longer ships.
  pub stale: bool,
  /// Maps whose overlay, as last written, the game holds open: it has loaded
  /// it, since a held destination is never written.
  pub loaded_by_game: Vec<SquadsOverlayMap>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BuiltOverlay {
  original_sha256: String,
  fingerprint: String,
  size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CachedHash {
  size: u64,
  modified: SystemTime,
  sha256: String,
}

/// Every overlay path DMM has written. A path stays after its file is removed
/// (`None`), so an overlay brought back by an addons backup restore is still
/// swept.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Record {
  overlays: BTreeMap<PathBuf, Option<BuiltOverlay>>,
  /// Skin and original map hashes, reused while size and modification time
  /// match, so the reception poll does not rehash them each minute.
  skin_hashes: BTreeMap<PathBuf, CachedHash>,
  /// Per map file name, the fingerprint of the last build that was refused
  /// (`Ok`) or failed (`Err`), so the reception poll does not redo it until a
  /// skin or the map changes. Cleared by every removal.
  #[serde(default)]
  failed_builds: BTreeMap<String, (String, Result<SquadsOverlayRefusal, String>)>,
  /// Per map file name, the overlay built at `pending_path` and not installed
  /// yet. Cleared by every removal.
  #[serde(default)]
  pending: BTreeMap<String, BuiltOverlay>,
  /// The `g<N>` folder of both maps' hero portraits; the next one once the
  /// shown or hidden VPKs change, so the HUD does not show images it cached.
  #[serde(default)]
  generation: u8,
  /// The `content_key` that `generation` was taken for.
  #[serde(default)]
  generation_content: String,
}

impl Record {
  /// An unparsable record is moved aside and a new one started: overlays are
  /// still found by their marker.
  fn load(path: &Path) -> Result<Self, Error> {
    let bytes = match fs::read(path) {
      Ok(bytes) => bytes,
      Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Self::default()),
      Err(error) => return Err(error.into()),
    };
    serde_json::from_slice(&bytes).or_else(|error| {
      let mut corrupt = path.as_os_str().to_owned();
      corrupt.push(".corrupt");
      fs::rename(path, &corrupt)?;
      log::warn!(
        "The Squads hot swap record was unreadable ({error}); moved to {} and started anew",
        Path::new(&corrupt).display()
      );
      Ok(Self::default())
    })
  }

  fn save(&self, path: &Path) -> Result<(), Error> {
    let parent = path
      .parent()
      .ok_or_else(|| Error::InvalidInput(format!("{} has no folder", path.display())))?;
    fs::create_dir_all(parent)?;
    let mut temp = tempfile::NamedTempFile::new_in(parent)?;
    let bytes = serde_json::to_vec_pretty(self)
      .map_err(|error| Error::InvalidInput(format!("Could not encode the record: {error}")))?;
    temp.write_all(&bytes)?;
    temp.as_file().sync_all()?;
    temp.persist(path).map_err(|error| error.error)?;
    Ok(())
  }

  fn file_sha256(&mut self, path: &Path) -> Result<String, Error> {
    let metadata = fs::metadata(path)?;
    let (size, modified) = (metadata.len(), metadata.modified()?);
    if let Some(cached) = self.skin_hashes.get(path)
      && cached.size == size
      && cached.modified == modified
    {
      return Ok(cached.sha256.clone());
    }
    let sha256 = sha256_file(path)?;
    self.skin_hashes.insert(
      path.to_path_buf(),
      CachedHash {
        size,
        modified,
        sha256: sha256.clone(),
      },
    );
    Ok(sha256)
  }
}

fn is_profile_folder(name: &str) -> bool {
  name.strip_prefix("profile_").is_some_and(|rest| {
    !rest.is_empty()
      && rest
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
  })
}

fn addons_dir(game_path: &Path) -> PathBuf {
  game_path.join("game").join("citadel").join("addons")
}

/// The profile folder the game mounted, from the `citadel/addons*` lines DMM
/// wrote to gameinfo.gi: `Some(None)` for the default profile. Server layers
/// come first and are skipped.
fn mounted_profile(marker_paths: &[String]) -> Option<Option<String>> {
  marker_paths.iter().find_map(|path| {
    let rest = path.strip_prefix("citadel/addons")?;
    if rest.is_empty() {
      return Some(None);
    }
    let folder = rest.strip_prefix('/')?;
    is_profile_folder(folder).then(|| Some(folder.to_string()))
  })
}

fn profile_addons(game_path: &Path, profile: Option<&str>) -> Option<PathBuf> {
  match profile {
    None => Some(addons_dir(game_path)),
    Some(folder) if is_profile_folder(folder) => Some(addons_dir(game_path).join(folder)),
    Some(_) => None,
  }
}

/// The only place an overlay is ever written.
fn overlay_path(game_path: &Path, profile: Option<&str>, map: SquadsOverlayMap) -> Option<PathBuf> {
  Some(
    profile_addons(game_path, profile)?
      .join(OVERLAY_DIR)
      .join(map.file_name()),
  )
}

/// Only ever read: the base game's files that hide a mounted skin.
fn vanilla_pak(game_path: &Path) -> PathBuf {
  game_path.join("game").join("citadel").join("pak01_dir.vpk")
}

/// Whether `path` is exactly an overlay path of some profile of `game_path`.
fn is_overlay_path(game_path: &Path, path: &Path) -> bool {
  let Some(map) = SquadsOverlayMap::of_path(path) else {
    return false;
  };
  let profiled = path
    .parent()
    .and_then(Path::parent)
    .and_then(Path::file_name)
    .and_then(|name| name.to_str())
    .and_then(|name| overlay_path(game_path, Some(name), map));
  overlay_path(game_path, None, map).as_deref() == Some(path) || profiled.as_deref() == Some(path)
}

fn is_symlink(path: &Path) -> bool {
  fs::symlink_metadata(path).is_ok_and(|metadata| metadata.file_type().is_symlink())
}

/// A failed open, rename or delete because another process holds the file.
fn is_sharing_violation(error: &std::io::Error) -> bool {
  const ERROR_SHARING_VIOLATION: i32 = 32;
  const ERROR_LOCK_VIOLATION: i32 = 33;
  const ERROR_USER_MAPPED_FILE: i32 = 1224;
  cfg!(windows)
    && matches!(
      error.raw_os_error(),
      Some(ERROR_SHARING_VIOLATION | ERROR_LOCK_VIOLATION | ERROR_USER_MAPPED_FILE)
    )
}

enum Removal {
  Removed,
  Absent,
  InUse,
}

/// Whether the map overlay at `path` is DMM's: it carries the marker, or it
/// is a recorded overlay from before the marker, matched by size.
fn owns_map(path: &Path, recorded: Option<&BuiltOverlay>) -> bool {
  build::has_marker(path)
    || recorded
      .is_some_and(|built| fs::metadata(path).is_ok_and(|metadata| metadata.len() == built.size))
}

/// Removes the file at `path` when `owned` says it is DMM's; any other file
/// there is left alone.
fn remove_overlay(
  game_path: &Path,
  path: &Path,
  owned: impl FnOnce() -> bool,
) -> Result<Removal, Error> {
  let Some(dir) = path.parent().filter(|_| is_overlay_path(game_path, path)) else {
    log::warn!("Squads overlay record names a path outside the overlay folders; leaving it");
    return Ok(Removal::Absent);
  };
  if is_symlink(dir) || is_symlink(path) {
    log::warn!(
      "Squads overlay folder {} is a link; leaving it",
      dir.display()
    );
    return Ok(Removal::Absent);
  }
  if path.exists() && !owned() {
    log::warn!("{} is not a file DMM wrote; leaving it", path.display());
    return Ok(Removal::Absent);
  }
  if in_use(path) {
    return Ok(Removal::InUse);
  }
  let removal = match fs::remove_file(path) {
    Ok(()) => Removal::Removed,
    Err(error) if error.kind() == ErrorKind::NotFound => Removal::Absent,
    Err(error) if is_sharing_violation(&error) || in_use(path) => return Ok(Removal::InUse),
    Err(error) => return Err(error.into()),
  };
  let _ = fs::remove_file(dir.join(TEMP_FILE));
  // Leaves the `maps` folder alone unless it is empty.
  let _ = fs::remove_dir(dir);
  Ok(removal)
}

/// Copies `built` over `destination` through a temp file in the same folder.
/// Returns false when the game opened the destination in the meantime.
fn install(built: &Path, destination: &Path) -> Result<bool, Error> {
  let dir = destination
    .parent()
    .ok_or_else(|| Error::InvalidInput(format!("{} has no folder", destination.display())))?;
  if is_symlink(dir) {
    return Err(Error::UnauthorizedPath(dir.display().to_string()));
  }
  fs::create_dir_all(dir)?;
  let temp = dir.join(TEMP_FILE);
  // Removed, then created new: a link planted at the temp name is never followed.
  match fs::remove_file(&temp) {
    Err(error) if error.kind() != ErrorKind::NotFound => return Err(error.into()),
    _ => {}
  }
  let copied = fs::OpenOptions::new()
    .write(true)
    .create_new(true)
    .open(&temp)
    .and_then(|mut file| {
      std::io::copy(&mut fs::File::open(built)?, &mut file)?;
      // On disk before the rename makes it the game's file.
      file.sync_all()
    });
  if let Err(error) = copied {
    let _ = fs::remove_file(&temp);
    return Err(error.into());
  }
  // The game may have opened the file since the first probe, and a rename
  // succeeds over a reader that shares delete access.
  if in_use(destination) {
    let _ = fs::remove_file(&temp);
    return Ok(false);
  }
  match fs::rename(&temp, destination) {
    Ok(()) => Ok(true),
    Err(error) => {
      let _ = fs::remove_file(&temp);
      if is_sharing_violation(&error) || in_use(destination) {
        Ok(false)
      } else {
        Err(error.into())
      }
    }
  }
}

/// A profile folder and its manifest, read once per overlay or query.
struct SkinLookup<'a> {
  addons: &'a Path,
  store: &'a Path,
  base: ProfileBase,
  manifest: ProfileVpkManifest,
}

impl<'a> SkinLookup<'a> {
  fn load(addons: &'a Path, store: &'a Path) -> Result<Self, Error> {
    Ok(Self {
      addons,
      store,
      base: ProfileBase::new(addons.to_path_buf())?,
      manifest: ProfileVpkManifest::load(addons)?,
    })
  }

  /// A skin's VPKs as `install_mod` would mount them, in mount order: the
  /// enabled files, else the prefixed copies in the profile, else the mod
  /// library's copies.
  fn resolve(&self, skin: &SquadsOverlaySkin) -> Result<(SquadsSkinSource, Vec<PathBuf>), Error> {
    ModManager::ensure_safe_mod_id(&skin.mod_id)?;
    if let Some(name) = skin.vpk_names.iter().find(|name| !is_plain_vpk_name(name)) {
      return Err(Error::InvalidInput(format!("Invalid VPK name: {name}")));
    }
    let unavailable = (SquadsSkinSource::Unavailable, Vec::new());
    let entry = self.manifest.mods.get(&skin.mod_id);
    if let Some(entry) = entry
      && entry.enabled
    {
      let mut paths = entry.file_paths(&self.base);
      let found = !paths.is_empty() && paths.iter().all(|path| path.is_file());
      // The lowest pak number mounts first (see `conflicts`).
      paths.sort_by_cached_key(|path| {
        let pak = path
          .file_name()
          .and_then(|name| name.to_str())
          .and_then(VpkManager::enabled_vpk_number);
        (pak.unwrap_or(u32::MAX), path.clone())
      });
      return Ok(if found {
        (SquadsSkinSource::Mounted, paths)
      } else {
        unavailable
      });
    }
    let mut paths = downloaded_vpks(self.addons, skin)?;
    if !paths.is_empty() {
      // `install_mod` enables them in file-tree order, which `vpk_names`
      // follows, else in the order they were disabled.
      let order: Vec<String> = if skin.vpk_names.is_empty() {
        entry
          .map(|entry| entry.disabled_vpks.clone())
          .unwrap_or_default()
      } else {
        let id = &skin.mod_id;
        skin
          .vpk_names
          .iter()
          .map(|name| format!("{id}_{name}"))
          .collect()
      };
      paths.sort_by_cached_key(|path| {
        let name = path.file_name().and_then(|name| name.to_str());
        let position = order
          .iter()
          .position(|wanted| Some(wanted.as_str()) == name);
        (position.unwrap_or(usize::MAX), path.clone())
      });
      return Ok((SquadsSkinSource::Profile, paths));
    }
    let library = self.store.join(&skin.mod_id);
    for folder in ["files", "extracted"] {
      let paths = library_vpks(&library.join(folder), &skin.vpk_names)?;
      if !paths.is_empty() {
        return Ok((SquadsSkinSource::Library, paths));
      }
    }
    Ok(unavailable)
  }

  /// The files of the `hidden` mods the game mounted at launch; a mod it did
  /// not mount has nothing to hide.
  fn mounted(&self, hidden: &[String]) -> Result<Vec<PathBuf>, Error> {
    let mut paths = Vec::new();
    for mod_id in hidden {
      ModManager::ensure_safe_mod_id(mod_id)?;
      if let Some(entry) = self.manifest.mods.get(mod_id)
        && entry.enabled
      {
        paths.extend(
          entry
            .file_paths(&self.base)
            .into_iter()
            .filter(|path| path.is_file()),
        );
      }
    }
    Ok(paths)
  }
}

/// The shown VPKs, one list per pick in mount order, and the hidden VPKs.
type ResolvedSkins = (Vec<Vec<PathBuf>>, Vec<PathBuf>);

/// The shown and the hidden VPKs of `wanted`.
fn resolve_skins(
  lookup: &SkinLookup,
  wanted: Wanted,
) -> Result<Result<ResolvedSkins, SquadsOverlayRefusal>, Error> {
  let mut shown = Vec::new();
  let mut seen = BTreeSet::new();
  for skin in wanted.skins {
    if !seen.insert(&skin.mod_id) {
      continue;
    }
    let (source, paths) = lookup.resolve(skin)?;
    if source == SquadsSkinSource::Unavailable {
      return Ok(Err(SquadsOverlayRefusal::MissingSkin {
        mod_id: skin.mod_id.clone(),
      }));
    }
    shown.push(paths);
  }
  // Picks never share a path, so their order only keeps the fingerprint stable.
  shown.sort();
  let mut hidden = lookup.mounted(wanted.hidden)?;
  hidden.sort();
  hidden.dedup();
  Ok(Ok((shown, hidden)))
}

fn collect_vpks(dir: &Path, out: &mut Vec<PathBuf>) -> Result<(), Error> {
  let entries = match fs::read_dir(dir) {
    Ok(entries) => entries,
    Err(error) if error.kind() == ErrorKind::NotFound => return Ok(()),
    Err(error) => return Err(error.into()),
  };
  for entry in entries {
    let entry = entry?;
    // Links are not followed out of the library.
    let kind = entry.file_type()?;
    let path = entry.path();
    if kind.is_dir() {
      collect_vpks(&path, out)?;
    } else if kind.is_file()
      && path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("vpk"))
    {
      out.push(path);
    }
  }
  Ok(())
}

/// The VPKs of a library folder named `names`, each matching exactly one
/// file, or all of them when `names` is empty. Empty when a name matches none
/// or several.
///
/// shortcut: an archive holding two VPKs with the same file name gets
/// qualified names in its file tree, which match nothing here, so that pick is
/// unavailable until it is installed. Resolve through the download's file tree
/// if such skins turn up.
fn library_vpks(dir: &Path, names: &[String]) -> Result<Vec<PathBuf>, Error> {
  let mut found = Vec::new();
  collect_vpks(dir, &mut found)?;
  found.sort();
  if names.is_empty() {
    return Ok(found);
  }
  let mut picked = Vec::new();
  for name in names {
    let mut matches = found
      .iter()
      .filter(|path| path.file_name().and_then(|file| file.to_str()) == Some(name.as_str()));
    match (matches.next(), matches.next()) {
      (Some(path), None) => picked.push(path.clone()),
      _ => return Ok(Vec::new()),
    }
  }
  Ok(picked)
}

/// A downloaded, not yet installed mod's `<mod id>_<name>.vpk` files. Names
/// come from listing the folder; `vpk_names` only filters them.
fn downloaded_vpks(addons: &Path, skin: &SquadsOverlaySkin) -> Result<Vec<PathBuf>, Error> {
  let prefix = format!("{}_", skin.mod_id);
  let mut paths = Vec::new();
  for entry in fs::read_dir(addons)? {
    let entry = entry?;
    let name = entry.file_name();
    let Some(name) = name.to_str() else { continue };
    let Some(original) = name.strip_prefix(&prefix) else {
      continue;
    };
    let wanted = skin.vpk_names.is_empty() || skin.vpk_names.iter().any(|n| n == original);
    if wanted && name.to_ascii_lowercase().ends_with(".vpk") && entry.file_type()?.is_file() {
      paths.push(entry.path());
    }
  }
  if !skin.vpk_names.is_empty() && paths.len() != skin.vpk_names.len() {
    return Ok(Vec::new());
  }
  Ok(paths)
}

/// What the shown and hidden VPKs add to an overlay, whichever its map.
fn content_key(
  record: &mut Record,
  (shown, hidden): (&[Vec<PathBuf>], &[PathBuf]),
  vanilla: &Path,
) -> Result<String, Error> {
  let mut hasher = Sha256::new();
  hasher.update(format!("{BUILD_VERSION}\n"));
  // In order: within a pick, the first VPK wins a shared path.
  for pick in shown {
    let mut hashes = Vec::new();
    for path in pick {
      hashes.push(record.file_sha256(path)?);
    }
    hasher.update(format!("show:{}\n", hashes.join(",")));
  }
  let mut hashes = BTreeSet::new();
  for path in hidden {
    hashes.insert(record.file_sha256(path)?);
  }
  for hash in hashes {
    hasher.update(format!("hide:{hash}\n"));
  }
  if !hidden.is_empty() {
    // Size and time rather than a hash: pak01's directory is large and every
    // patch rewrites it.
    let identity = fs::metadata(vanilla)
      .and_then(|metadata| Ok((metadata.len(), metadata.modified()?)))
      .ok();
    hasher.update(format!("vanilla:{identity:?}\n"));
  }
  Ok(format!("{:x}", hasher.finalize()))
}

fn fingerprint(
  map: SquadsOverlayMap,
  original_sha256: &str,
  content_key: &str,
  generation: u8,
) -> String {
  let mut hasher = Sha256::new();
  hasher.update(format!(
    "{map:?}\n{original_sha256}\n{content_key}\n{generation}\n"
  ));
  format!("{:x}", hasher.finalize())
}

/// About the size of the built overlay: the map plus what skins and the base
/// game may add, which the build caps.
fn expected_size(
  original: &Path,
  (shown, hidden): (&[Vec<PathBuf>], &[PathBuf]),
) -> Result<u64, Error> {
  let mut added = 0u64;
  for path in shown.iter().flatten().chain(hidden) {
    added = added.saturating_add(fs::metadata(path)?.len());
  }
  Ok(fs::metadata(original)?.len() + added.min(build::MAX_SKIN_BYTES))
}

fn original_map(game_path: &Path, map: SquadsOverlayMap) -> PathBuf {
  game_path
    .join("game")
    .join("citadel")
    .join("maps")
    .join(map.file_name())
}

fn lock() -> std::sync::MutexGuard<'static, ()> {
  OVERLAY_LOCK
    .lock()
    .unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn work_root(record_path: &Path) -> PathBuf {
  record_path.with_file_name(WORK_DIR)
}

fn pending_path(record_path: &Path, map: SquadsOverlayMap) -> PathBuf {
  work_root(record_path).join(format!("{PENDING_PREFIX}{}", map.file_name()))
}

/// Deletes build folders a crash left behind. Callers hold the lock, so no
/// build is running.
fn sweep_work(record_path: &Path) {
  let Ok(entries) = fs::read_dir(work_root(record_path)) else {
    return;
  };
  for entry in entries.flatten() {
    if !entry.file_name().to_string_lossy().starts_with(WORK_PREFIX) {
      continue;
    }
    let removed = if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
      fs::remove_dir_all(entry.path())
    } else {
      fs::remove_file(entry.path())
    };
    if let Err(error) = removed {
      log::warn!("Could not delete an old Squads overlay build file: {error}");
    }
  }
}

/// An IO failure that may pass on its own, such as a full disk or a file
/// another program locks, so it is not remembered as the build's outcome.
fn is_transient(error: &Error) -> bool {
  matches!(error, Error::Io(io) if !matches!(io.kind(), ErrorKind::UnexpectedEof | ErrorKind::InvalidData))
}

/// Builds the overlay of `profile` for exactly `wanted`, removing overlays
/// left in other profiles or built from an older map. `store` is the mod
/// library.
fn apply(
  game_path: &Path,
  record_path: &Path,
  store: &Path,
  profile: Option<&str>,
  map: SquadsOverlayMap,
  wanted: Wanted,
  space: SpaceProbe,
) -> Result<SquadsOverlayOutcome, Error> {
  let _lock = lock();
  if wanted.is_empty() {
    return remove_all_locked(game_path, record_path);
  }
  if crate::live_match::guard::holds() {
    return Ok(SquadsOverlayOutcome::Refused {
      reason: SquadsOverlayRefusal::Matchmaking,
    });
  }
  let Some(destination) = overlay_path(game_path, profile, map) else {
    return Ok(SquadsOverlayOutcome::Refused {
      reason: SquadsOverlayRefusal::UnsupportedProfile,
    });
  };
  let mut record = Record::load(record_path)?;
  let loaded = record.clone();
  sweep_work(record_path);
  let outcome = apply_with_record(
    game_path,
    &mut record,
    record_path,
    &destination,
    (map, store),
    wanted,
    space,
  );
  if let Ok(SquadsOverlayOutcome::Refused { reason }) = &outcome {
    log_outcome(map.file_name(), &format!("refused: {reason:?}"));
  }
  record.skin_hashes.retain(|path, _| path.is_file());
  if record != loaded {
    record.save(record_path)?;
  }
  outcome
}

fn apply_with_record(
  game_path: &Path,
  record: &mut Record,
  record_path: &Path,
  destination: &Path,
  (map, store): (SquadsOverlayMap, &Path),
  wanted: Wanted,
  space: SpaceProbe,
) -> Result<SquadsOverlayOutcome, Error> {
  // Read in place, sharing it with the game; checked again before install to
  // catch a game update during the build.
  let original = original_map(game_path, map);
  if let Err(error) = fs::File::open(&original)
    && is_sharing_violation(&error)
  {
    log_outcome(map.file_name(), "deferred: the game holds the original map");
    return Ok(SquadsOverlayOutcome::Deferred);
  }
  let original_sha256 = record.file_sha256(&original)?;
  // Other profiles' overlays, and any of this profile's built from an older
  // map: a game update makes each map's overlay stale.
  let mut leftovers = Vec::new();
  for (path, built) in record.overlays.clone() {
    if !path.exists() {
      continue;
    }
    let stale = match (built, SquadsOverlayMap::of_path(&path)) {
      (Some(built), Some(of)) => {
        built.original_sha256 != record.file_sha256(&original_map(game_path, of))?
      }
      _ => false,
    };
    if path.parent() != destination.parent() || stale {
      leftovers.push(path);
    }
  }
  for path in leftovers {
    let recorded = record.overlays.get(&path).cloned().flatten();
    match remove_overlay(game_path, &path, || owns_map(&path, recorded.as_ref()))? {
      Removal::InUse => log::warn!(
        "Squads overlay {} is in use; removing it later",
        path.display()
      ),
      Removal::Removed | Removal::Absent => {
        record.overlays.insert(path, None);
      }
    }
  }
  // A file there DMM did not write is the user's, and every later sweep would
  // delete it once overwritten.
  let recorded = record.overlays.get(destination).cloned().flatten();
  if fs::symlink_metadata(destination).is_ok() && !owns_map(destination, recorded.as_ref()) {
    return Ok(SquadsOverlayOutcome::Refused {
      reason: SquadsOverlayRefusal::ForeignFile,
    });
  }

  let addons = destination
    .parent()
    .and_then(Path::parent)
    .ok_or_else(|| Error::InvalidInput("Overlay path has no profile folder".into()))?;
  let (shown, hidden) = match resolve_skins(&SkinLookup::load(addons, store)?, wanted)? {
    Ok(resolved) => resolved,
    Err(reason) => return Ok(SquadsOverlayOutcome::Refused { reason }),
  };
  let vanilla = vanilla_pak(game_path);
  let content = content_key(record, (&shown, &hidden), &vanilla)?;
  if record.generation_content != content {
    record.generation = (record.generation + 1) % GENERATIONS;
    record.generation_content = content;
  }
  let generation = record.generation;
  let fingerprint = fingerprint(
    map,
    &original_sha256,
    &record.generation_content,
    generation,
  );
  let name = map.file_name().to_string();
  let pending = pending_path(record_path, map);
  if let Some(Some(built)) = record.overlays.get(destination)
    && built.fingerprint == fingerprint
    && fs::metadata(destination).is_ok_and(|metadata| metadata.len() == built.size)
    // The game may hold its loaded overlay without read sharing: then it is the one installed.
    && (build::has_marker(destination) || in_use(destination))
  {
    // A pick taken back before its build could go in.
    if record.pending.remove(&name).is_some() {
      let _ = fs::remove_file(&pending);
    }
    forget_logged(map.file_name());
    return Ok(SquadsOverlayOutcome::Unchanged);
  }
  if let Some((failed_for, result)) = record.failed_builds.get(&name)
    && *failed_for == fingerprint
  {
    return match result {
      Ok(reason) => Ok(SquadsOverlayOutcome::Refused {
        reason: reason.clone(),
      }),
      Err(message) => Err(Error::InvalidInput(message.clone())),
    };
  }

  // Built as soon as the skins change, even while the game holds the
  // destination, so a retry only installs it.
  let built = match record.pending.get(&name) {
    Some(built)
      if built.fingerprint == fingerprint
        && fs::metadata(&pending).is_ok_and(|metadata| metadata.len() == built.size) =>
    {
      built.clone()
    }
    _ => {
      if record.pending.remove(&name).is_some() {
        let _ = fs::remove_file(&pending);
      }
      let root = work_root(record_path);
      // The build unpacks the map beside its archive, and the install copies
      // that archive into the addons folder later.
      let expected = expected_size(&original, (&shown, &hidden))?;
      if let Some(reason) = space::check(
        space,
        &[(&root, expected.saturating_mul(2)), (destination, expected)],
      ) {
        return Ok(SquadsOverlayOutcome::Refused { reason });
      }
      fs::create_dir_all(&root)?;
      let work = tempfile::Builder::new()
        .prefix(WORK_PREFIX)
        .tempdir_in(&root)?;
      let output = match build::build_overlay(
        &original,
        (&shown, &hidden),
        &vanilla,
        work.path(),
        build::MAX_SKIN_BYTES,
        generation,
      ) {
        Ok(output) => output,
        Err(BuildError::Refused(reason)) => {
          record
            .failed_builds
            .insert(name, (fingerprint, Ok(reason.clone())));
          return Ok(SquadsOverlayOutcome::Refused { reason });
        }
        Err(BuildError::Failed(error)) => {
          if !is_transient(&error) {
            record
              .failed_builds
              .insert(name, (fingerprint, Err(error.to_string())));
          }
          return Err(error);
        }
      };
      fs::rename(&output, &pending)?;
      let built = BuiltOverlay {
        original_sha256: original_sha256.clone(),
        fingerprint,
        size: fs::metadata(&pending)?.len(),
      };
      record.pending.insert(name.clone(), built.clone());
      built
    }
  };
  if record.file_sha256(&original)? != built.original_sha256 {
    record.pending.remove(&name);
    let _ = fs::remove_file(&pending);
    return Ok(SquadsOverlayOutcome::Refused {
      reason: SquadsOverlayRefusal::OriginalChanged,
    });
  }
  // The guard may have started a hold during the build.
  if crate::live_match::guard::holds() {
    return Ok(SquadsOverlayOutcome::Refused {
      reason: SquadsOverlayRefusal::Matchmaking,
    });
  }
  // Probed before the copy: the game holds the hideout's file for as long as
  // the player stays there, and each retry would copy 300 MB for nothing.
  if in_use(destination) {
    log_outcome(map.file_name(), "deferred: the game holds the destination");
    return Ok(SquadsOverlayOutcome::Deferred);
  }
  if let Some(reason) = space::check(space, &[(destination, built.size)]) {
    return Ok(SquadsOverlayOutcome::Refused { reason });
  }
  // Recorded before the file exists, so a crash mid-install still leaves a
  // path the next sweep removes.
  record
    .overlays
    .entry(destination.to_path_buf())
    .or_insert(None);
  record.save(record_path)?;
  if !install(&pending, destination)? {
    log_outcome(
      map.file_name(),
      "deferred: the game opened the destination during the copy",
    );
    return Ok(SquadsOverlayOutcome::Deferred);
  }
  record
    .overlays
    .insert(destination.to_path_buf(), Some(built));
  record.pending.remove(&name);
  record.failed_builds.remove(&name);
  if let Err(error) = fs::remove_file(&pending) {
    log::warn!("Could not delete a built Squads overlay: {error}");
  }
  // Every write is logged, even one that repeats the last counts.
  forget_logged(map.file_name());
  log_outcome(
    map.file_name(),
    &format!(
      "written: {} skin files shown, {} hidden",
      shown.iter().map(Vec::len).sum::<usize>(),
      hidden.len()
    ),
  );
  Ok(SquadsOverlayOutcome::Applied)
}

fn remove_all(game_path: &Path, record_path: &Path) -> Result<SquadsOverlayOutcome, Error> {
  let _lock = lock();
  remove_all_locked(game_path, record_path)
}

/// The map overlay paths of every profile that the record lacks but whose file
/// carries DMM's marker: left by a record that was lost or unreadable.
fn unrecorded_overlays(game_path: &Path, record: &Record) -> Vec<PathBuf> {
  let mut profiles = vec![None];
  if let Ok(entries) = fs::read_dir(addons_dir(game_path)) {
    profiles.extend(
      entries
        .flatten()
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| is_profile_folder(name))
        .map(Some),
    );
  }
  profiles
    .iter()
    .flat_map(|profile| {
      SquadsOverlayMap::ALL.map(|map| overlay_path(game_path, profile.as_deref(), map))
    })
    .flatten()
    .filter(|path| {
      !record.overlays.contains_key(path)
        && !is_symlink(path)
        && path.is_file()
        && build::has_marker(path)
    })
    .collect()
}

fn remove_all_locked(game_path: &Path, record_path: &Path) -> Result<SquadsOverlayOutcome, Error> {
  let mut record = Record::load(record_path)?;
  let loaded = record.clone();
  for path in unrecorded_overlays(game_path, &record) {
    log::warn!(
      "Squads overlay {} is not in the record; removing it by its marker",
      path.display()
    );
    record.overlays.insert(path, None);
  }
  let (mut removed, mut deferred) = (false, false);
  let mut first_error = None;
  let mut warn_failures = None;
  let paths: Vec<PathBuf> = record.overlays.keys().cloned().collect();
  for path in paths {
    let recorded = record.overlays.get(&path).cloned().flatten();
    match remove_overlay(game_path, &path, || owns_map(&path, recorded.as_ref())) {
      Ok(Removal::InUse) => deferred = true,
      Ok(Removal::Removed) => {
        removed = true;
        record.overlays.insert(path, None);
      }
      Ok(Removal::Absent) => {
        record.overlays.insert(path, None);
      }
      Err(error) => {
        if *warn_failures.get_or_insert_with(|| take_failure_log(&PATH_FAILURE_LOGGED)) {
          log::warn!(
            "Could not remove Squads overlay {}: {error}",
            path.display()
          );
        }
        first_error.get_or_insert(error);
      }
    }
  }
  record.failed_builds.clear();
  record.pending.clear();
  for map in SquadsOverlayMap::ALL {
    match fs::remove_file(pending_path(record_path, map)) {
      Err(error) if error.kind() != ErrorKind::NotFound => {
        log::warn!("Could not delete a built Squads overlay: {error}");
      }
      _ => {}
    }
  }
  sweep_work(record_path);
  if record != loaded {
    record.save(record_path)?;
  }
  if let Some(error) = first_error {
    return Err(error);
  }
  if deferred {
    log_outcome(REMOVAL, "deferred: the game holds an overlay");
    return Ok(SquadsOverlayOutcome::Deferred);
  }
  for map in SquadsOverlayMap::ALL {
    forget_logged(map.file_name());
  }
  forget_logged(REMOVAL);
  Ok(if removed {
    log::info!("Squads overlays removed");
    SquadsOverlayOutcome::Removed
  } else {
    SquadsOverlayOutcome::Unchanged
  })
}

fn status(game_path: &Path, record_path: &Path) -> Result<SquadsOverlayStatus, Error> {
  let _lock = lock();
  let mut record = Record::load(record_path)?;
  let loaded = record.clone();
  let (mut installed, mut stale, mut loaded_by_game) = (false, false, Vec::new());
  for (path, built) in loaded.overlays.iter().filter(|(path, _)| path.is_file()) {
    installed = true;
    let Some(map) = SquadsOverlayMap::of_path(path) else {
      continue;
    };
    if let Some(built) = built
      && fs::metadata(path).is_ok_and(|metadata| metadata.len() == built.size)
      && in_use(path)
    {
      loaded_by_game.push(map);
    }
    let current = record.file_sha256(&original_map(game_path, map))?;
    stale |= built
      .as_ref()
      .is_none_or(|built| built.original_sha256 != current);
  }
  if record != loaded {
    record.save(record_path)?;
  }
  Ok(SquadsOverlayStatus {
    installed,
    stale,
    loaded_by_game,
  })
}

fn record_path(app: &AppHandle) -> Result<PathBuf, Error> {
  Ok(app.path().app_data_dir()?.join(RECORD_FILE))
}

async fn blocking<T: Send + 'static>(
  task: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, Error> {
  tauri::async_runtime::spawn_blocking(task)
    .await
    .map_err(|error| Error::BackgroundTaskFailed(format!("Squads overlay task failed: {error}")))?
}

fn swappable_skins(
  addons: &Path,
  store: &Path,
  skins: &[SquadsOverlaySkin],
) -> Result<Vec<SquadsSwappableSkin>, Error> {
  let lookup = SkinLookup::load(addons, store)?;
  skins
    .iter()
    .map(|skin| {
      Ok(SquadsSwappableSkin {
        mod_id: skin.mod_id.clone(),
        source: lookup.resolve(skin)?.0,
      })
    })
    .collect()
}

struct MountedGame {
  game_path: PathBuf,
  running: bool,
  /// `None` when the game did not mount the default profile or a `profile_*` folder.
  profile: Option<Option<String>>,
  store: PathBuf,
}

fn mounted_game() -> Result<MountedGame, Error> {
  let mut manager = MANAGER
    .lock()
    .map_err(|_| Error::BackgroundTaskFailed("Mod manager lock poisoned".into()))?;
  let game_path = manager
    .get_steam_manager()
    .get_game_path()
    .cloned()
    .ok_or(Error::GamePathNotSet)?;
  let running = manager.is_game_running()?;
  let markers = manager
    .get_config_manager()
    .marker_addons_paths(&game_path)?;
  Ok(MountedGame {
    store: manager.get_mods_store_path()?,
    profile: mounted_profile(&markers),
    game_path,
    running,
  })
}

/// Rebuilds the mounted profile's overlay to show exactly `skins` (one per
/// hero) and hide the mounted mods in `hidden`. Two empty lists remove it.
#[tauri::command]
pub async fn apply_squads_overlay(
  app: AppHandle,
  map: SquadsOverlayMap,
  skins: Vec<SquadsOverlaySkin>,
  hidden: Vec<String>,
) -> Result<SquadsOverlayOutcome, Error> {
  let record = record_path(&app)?;
  if skins.is_empty() && hidden.is_empty() {
    let game_path = crate::commands::state::game_path()?;
    return blocking(move || remove_all(&game_path, &record)).await;
  }
  if !cfg!(windows) {
    log_outcome(map.file_name(), "refused: only Windows is supported");
    return Ok(SquadsOverlayOutcome::Refused {
      reason: SquadsOverlayRefusal::UnsupportedPlatform,
    });
  }
  let game = mounted_game()?;
  if !game.running {
    log_outcome(map.file_name(), "refused: the game is not running");
    return Ok(SquadsOverlayOutcome::Refused {
      reason: SquadsOverlayRefusal::GameNotRunning,
    });
  }
  let Some(profile) = game.profile else {
    log_outcome(
      map.file_name(),
      "refused: the game did not mount a DMM profile",
    );
    return Ok(SquadsOverlayOutcome::Refused {
      reason: SquadsOverlayRefusal::UnsupportedProfile,
    });
  };
  blocking(move || {
    let wanted = Wanted {
      skins: &skins,
      hidden: &hidden,
    };
    apply(
      &game.game_path,
      &record,
      &game.store,
      profile.as_deref(),
      map,
      wanted,
      &space::disk_volume,
    )
  })
  .await
}

/// Where each skin of the profile the game mounted would be read from, as
/// `apply_squads_overlay` resolves it. `Mounted` is the skin shown since launch.
/// `None` when the game did not mount a DMM profile.
#[tauri::command]
pub async fn get_squads_swappable_skins(
  skins: Vec<SquadsOverlaySkin>,
) -> Result<Option<Vec<SquadsSwappableSkin>>, Error> {
  let game = mounted_game()?;
  let Some(addons) = game
    .profile
    .and_then(|profile| profile_addons(&game.game_path, profile.as_deref()))
  else {
    return Ok(None);
  };
  blocking(move || swappable_skins(&addons, &game.store, &skins).map(Some)).await
}

/// Removes every overlay DMM wrote, in any profile. Run it when the feature is
/// turned off, the game closes, the profile changes, the player leaves Squads,
/// and at startup.
#[tauri::command]
pub async fn remove_squads_overlays(app: AppHandle) -> Result<SquadsOverlayOutcome, Error> {
  let record = record_path(&app)?;
  let game_path = crate::commands::state::game_path()?;
  blocking(move || remove_all(&game_path, &record)).await
}

#[tauri::command]
pub async fn get_squads_overlay_status(app: AppHandle) -> Result<SquadsOverlayStatus, Error> {
  let record = record_path(&app)?;
  let game_path = crate::commands::state::game_path()?;
  blocking(move || status(&game_path, &record)).await
}

/// Removes every overlay for the matchmaking guard, on its own thread. True
/// once none is left; a file the game holds or a failed delete is retried.
pub(crate) fn remove_for_guard(app: &AppHandle, game_path: &Path) -> bool {
  let outcome = record_path(app).and_then(|record| remove_all(game_path, &record));
  match outcome {
    Ok(SquadsOverlayOutcome::Removed) => {
      log::info!("Squads overlays removed for the matchmaking guard");
      true
    }
    Ok(SquadsOverlayOutcome::Deferred) => false,
    Ok(_) => true,
    Err(error) => {
      if take_failure_log(&GUARD_FAILURE_LOGGED) {
        log::warn!("The matchmaking guard could not remove the Squads overlays: {error}");
      }
      false
    }
  }
}

/// Overlays are for the session they were built in: none may reach a new
/// launch, modded or vanilla. A launch while the game runs only focuses it, so
/// that session keeps its overlays. A removal that fails is logged and never
/// stops the launch.
pub(crate) async fn remove_before_launch(app: &AppHandle) {
  let (Ok(record), Ok(game_path)) = (record_path(app), crate::commands::state::game_path()) else {
    return;
  };
  // A failed check still removes: an overlay the game holds is left anyway.
  let running = MANAGER
    .lock()
    .ok()
    .and_then(|mut manager| manager.is_game_running().ok())
    .unwrap_or(false);
  let removal = blocking(move || {
    sweep_before_launch(&game_path, &record, running);
    Ok(())
  });
  if let Err(error) = removal.await {
    log::warn!("Could not remove Squads overlays before launch; launching anyway: {error}");
  }
}

fn sweep_before_launch(game_path: &Path, record_path: &Path, game_running: bool) {
  if game_running {
    log::info!("The game is running; its Squads overlays stay for this session");
    return;
  }
  match remove_all(game_path, record_path) {
    Ok(SquadsOverlayOutcome::Deferred) => {
      log::warn!("A Squads overlay is in use by the game and stays until it closes");
    }
    Ok(SquadsOverlayOutcome::Removed) => log::info!("Removed Squads overlays before launch"),
    Ok(_) => {}
    Err(error) => {
      log::warn!("Could not remove Squads overlays before launch; launching anyway: {error}");
    }
  }
}

/// What the log tells the player when DMM closes with overlays the game holds.
const LEFT_IN_GAME: &str = "Next-match skins are still in the game folder; open DMM after \
                            closing the game to remove them";

/// Removes every overlay as DMM exits, so none reaches a launch from Steam. One
/// the game holds stays recorded for the next start to remove. Gives up rather
/// than wait on a running overlay operation or the mod manager.
pub(crate) fn remove_on_exit(app: &AppHandle) {
  let Ok(record) = record_path(app) else {
    return;
  };
  let game_path = MANAGER
    .try_lock()
    .ok()
    .and_then(|manager| manager.get_steam_manager().get_game_path().cloned());
  let lock = match OVERLAY_LOCK.try_lock() {
    Ok(guard) => Some(guard),
    Err(std::sync::TryLockError::Poisoned(poisoned)) => Some(poisoned.into_inner()),
    Err(std::sync::TryLockError::WouldBlock) => None,
  };
  let (Some(game_path), Some(_lock)) = (game_path, lock) else {
    if record.is_file() {
      log::warn!("Squads overlays were busy as DMM closed. {LEFT_IN_GAME}");
    }
    return;
  };
  match remove_all_locked(&game_path, &record) {
    Ok(SquadsOverlayOutcome::Deferred) => log::warn!("{LEFT_IN_GAME}"),
    Ok(SquadsOverlayOutcome::Removed) => log::info!("Removed Squads overlays as DMM closed"),
    Ok(_) => {}
    Err(error) => {
      log::warn!("Could not remove Squads overlays as DMM closed ({error}). {LEFT_IN_GAME}")
    }
  }
}

#[cfg(test)]
mod tests;
