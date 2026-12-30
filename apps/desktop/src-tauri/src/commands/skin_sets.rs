//! Live skin sets: several skins for one hero, cycled in game without reload.
//!
//! Each set is stored as a local mod in the mods store (`local-skinset-<id>`)
//! holding the self-contained VPK (model, skeleton, clips, graphs, isolated
//! materials, and mip-capped textures), `metadata.json`, and `skinset.json`
//! (editable configuration).
mod publication;

use std::{
  collections::BTreeMap,
  io::Read as _,
  path::{Component, Path, PathBuf},
  sync::{Arc, Mutex},
};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use source2_model::vpk_extract::VpkArchive;
use ts_rs::TS;
use vpkmanager::skin_set::{self, GameFiles, SkinEntry, SkinSetRequest, Trigger};

use crate::{
  app_runtime::AppHandle,
  commands::foundry::write_workspace_entry,
  errors::Error,
  mod_manager::{
    filesystem_helper::FileSystemHelper,
    mods_store::{self, SKIN_SET_PREFIX as MOD_PREFIX},
    shard::ProfileBase,
    vpk_manifest::ProfileVpkManifest,
  },
  vpk_archive_cache::open_archive,
};

static STORE_WRITE: Mutex<()> = Mutex::new(());
const CONFIG_FILE: &str = "skinset.json";
const OUTPUT_FILE: &str = "skin_set_dir.vpk";

#[derive(Serialize, TS, Clone, Debug)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct SkinSetCandidate {
  /// The owning mod's id (from the profile manifest or the mods store).
  pub mod_id: String,
  pub vpk_path: String,
  pub vpk_label: String,
  /// Hero model the VPK replaces, e.g. `models/heroes_wip/drifter/drifter.vmdl_c`.
  pub model: String,
  /// Hero folder name, e.g. `drifter`.
  pub hero: String,
  /// Hero name players see, e.g. `Vindicta` for `hornet_v3`.
  pub hero_name: String,
}

#[derive(Serialize, Deserialize, TS, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub enum SkinSetSlotKind {
  Stock,
  Mod,
}

#[derive(Serialize, Deserialize, TS, Clone, Debug)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct SkinSetSlot {
  pub kind: SkinSetSlotKind,
  pub label: String,
  #[ts(optional)]
  pub mod_id: Option<String>,
  #[ts(optional)]
  pub vpk_path: Option<String>,
}

#[derive(Serialize, Deserialize, TS, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub enum SkinSetTriggerKind {
  Crouch,
  LookUpCrouch,
}

#[derive(Serialize, Deserialize, TS, Clone, Debug)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct SkinSetTrigger {
  pub kind: SkinSetTriggerKind,
  /// Degrees the player must look up for `lookUpCrouch`.
  pub pitch: f64,
}

/// Maximum texture dimension kept when stripping top mip levels from donor `.vtex_c`s.
#[derive(Serialize, Deserialize, TS, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub enum SkinSetTextureCap {
  Original,
  Max2048,
  #[default]
  Max1024,
  Max512,
}

impl SkinSetTextureCap {
  const fn max_dim(self) -> Option<u16> {
    match self {
      Self::Original => None,
      Self::Max2048 => Some(2048),
      Self::Max1024 => Some(1024),
      Self::Max512 => Some(512),
    }
  }
}

#[derive(Serialize, Deserialize, TS, Clone, Debug)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct SkinSetConfig {
  /// Empty for a new set; the build assigns one.
  pub id: String,
  pub name: String,
  pub model: String,
  /// Cycle order; the first skin shows by default and in menus.
  pub skins: Vec<SkinSetSlot>,
  pub trigger: SkinSetTrigger,
  /// Max texture width/height for donor skins; defaults to `max1024`.
  #[serde(default)]
  pub texture_cap: SkinSetTextureCap,
}

#[derive(Serialize, TS, Clone, Debug)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct SkinSetSkinReport {
  pub label: String,
  pub meshes: usize,
  pub folded_bones: usize,
}

#[derive(Serialize, TS, Clone, Debug)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct SkinSetBuildResult {
  pub mod_id: String,
  pub output_path: String,
  pub config: SkinSetConfig,
  pub skins: Vec<SkinSetSkinReport>,
  pub model_bones: usize,
  pub animation_bones: usize,
  pub clips: usize,
  pub file_count: usize,
  #[ts(type = "number")]
  pub size_bytes: u64,
  pub texture_count: usize,
}

/// Hero folder of `models/<group>/<hero>/<hero>.vmdl_c`. The folder may carry a
/// version suffix, e.g. `hornet_v3/hornet.vmdl_c`.
fn hero_of(model: &str) -> Option<String> {
  let rest = model.strip_prefix("models/")?.strip_suffix(".vmdl_c")?;
  let mut parts = rest.rsplit('/');
  let file = parts.next()?;
  let folder = parts.next()?;
  let is_hero = folder
    .strip_prefix(file)
    .is_some_and(|suffix| suffix.is_empty() || suffix.starts_with("_v"));
  (is_hero && rest.starts_with("heroes")).then(|| folder.to_owned())
}

fn hero_name(model: &str, folder: &str) -> String {
  hero_parser::detect_hero_from_paths(&[model.to_owned()])
    .hero_display
    .unwrap_or_else(|| folder.to_owned())
}

fn is_directory_vpk(path: &Path) -> bool {
  if !path
    .extension()
    .is_some_and(|extension| extension.eq_ignore_ascii_case("vpk"))
  {
    return false;
  }
  let mut signature = [0; 4];
  std::fs::File::open(path)
    .and_then(|mut file| file.read_exact(&mut signature))
    .is_ok()
    && u32::from_le_bytes(signature) == 0x55aa_1234
}

fn walk_files(root: &Path) -> Result<Vec<PathBuf>, Error> {
  let mut pending = vec![(root.to_owned(), 0usize)];
  let mut files = Vec::new();
  while let Some((directory, depth)) = pending.pop() {
    if depth > 32 {
      return Err(Error::InvalidInput(
        "The mod folder is nested too deeply.".into(),
      ));
    }
    for entry in std::fs::read_dir(directory)? {
      let entry = entry?;
      let kind = entry.file_type()?;
      if kind.is_dir() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.starts_with("prepared-") && name != "extracted" {
          pending.push((entry.path(), depth + 1));
        }
      } else if kind.is_file() {
        files.push(entry.path());
        if files.len() > 20_000 {
          return Err(Error::InvalidInput(
            "The mod folder contains too many files.".into(),
          ));
        }
      }
    }
  }
  files.sort();
  Ok(files)
}

fn base_archive() -> Result<Arc<VpkArchive>, Error> {
  let mut manager = super::state::MANAGER
    .lock()
    .map_err(|e| Error::BackgroundTaskFailed(e.to_string()))?;
  let game_path = manager
    .get_steam_manager()
    .get_game_path()
    .cloned()
    .or_else(|| manager.find_game().ok())
    .ok_or_else(|| Error::InvalidInput("Deadlock's game files were not found.".into()))?;
  let pak_path = game_path.join("game").join("citadel").join("pak01_dir.vpk");
  if !pak_path.is_file() {
    return Err(Error::InvalidInput(
      "Deadlock's base pak01_dir.vpk was not found.".into(),
    ));
  }
  open_archive(&pak_path, None)
}

fn scan_vpk(mod_id: &str, path: &Path, out: &mut Vec<SkinSetCandidate>) {
  if !is_directory_vpk(path) {
    return;
  }
  let archive = match open_archive(path, None) {
    Ok(archive) => archive,
    Err(error) => {
      log::warn!(
        "[SkinSets] Skipping unreadable VPK {}: {error}",
        path.display()
      );
      return;
    }
  };
  let entries = archive.list_entries();
  if entries.iter().any(|e| e.contains("/dmm_skinset_skin")) {
    return; // a skin set's own output
  }
  for entry in entries {
    if let Some(hero) = hero_of(&entry) {
      out.push(SkinSetCandidate {
        mod_id: mod_id.to_owned(),
        vpk_path: path.to_string_lossy().into_owned(),
        vpk_label: path
          .file_name()
          .unwrap_or_default()
          .to_string_lossy()
          .into_owned(),
        hero_name: hero_name(&entry, &hero),
        model: entry,
        hero,
      });
    }
  }
}

fn collect_candidates(
  store: &Path,
  profile: Option<&ProfileBase>,
) -> Result<Vec<SkinSetCandidate>, Error> {
  let mut out = Vec::new();
  let mut store_variants = BTreeMap::new();
  if store.is_dir() {
    for dir in std::fs::read_dir(store)? {
      let dir = dir?;
      let mod_id = dir.file_name().to_string_lossy().into_owned();
      if mod_id.starts_with(MOD_PREFIX)
        || mod_id.starts_with("local-skinsets-")
        || !dir.file_type()?.is_dir()
      {
        continue;
      }
      let start = out.len();
      for path in walk_files(&dir.path()).unwrap_or_default() {
        scan_vpk(&mod_id, &path, &mut out);
      }
      for candidate in &out[start..] {
        store_variants.insert(
          (mod_id.clone(), candidate.vpk_label.clone()),
          PathBuf::from(&candidate.vpk_path),
        );
      }
    }
  }
  if let Some(base) = profile {
    let manifest = ProfileVpkManifest::load(base)?;
    for (mod_id, entry) in &manifest.mods {
      if mod_id.starts_with(MOD_PREFIX) {
        continue;
      }
      for (index, path) in entry.file_paths(base).into_iter().enumerate() {
        if let Some(name) = entry.original_vpk_names.get(index)
          && let Some(stored) = store_variants.get(&(mod_id.clone(), name.clone()))
          && FileSystemHelper::new()
            .files_have_same_contents(&path, stored)
            .unwrap_or(false)
        {
          continue;
        }
        scan_vpk(mod_id, &path, &mut out);
      }
    }
  }
  out.sort_by(|a, b| (&a.hero, &a.mod_id, &a.vpk_path).cmp(&(&b.hero, &b.mod_id, &b.vpk_path)));
  out.dedup_by(|a, b| a.vpk_path == b.vpk_path && a.model == b.model);
  Ok(out)
}

/// Skin mods available for skin sets in the active profile and the mods store.
#[tauri::command]
pub async fn list_skin_set_candidates(
  app: AppHandle,
  profile_folder: Option<String>,
) -> Result<Vec<SkinSetCandidate>, Error> {
  let store = mods_store::dir(&app)?;
  let profile = super::state::MANAGER
    .lock()
    .map_err(|error| Error::BackgroundTaskFailed(error.to_string()))?
    .get_addons_path(profile_folder.as_deref())
    .ok();
  tauri::async_runtime::spawn_blocking(move || collect_candidates(&store, profile.as_ref()))
    .await
    .map_err(|error| Error::BackgroundTaskFailed(error.to_string()))?
}

/// Every saved skin set, so its order and skins can be edited and rebuilt.
#[tauri::command]
pub async fn list_skin_sets(app: AppHandle) -> Result<Vec<SkinSetConfig>, Error> {
  let _write = lock_skin_set_store()?;
  let store = mods_store::dir(&app)?;
  publication::recover(&store)?;
  let mut sets = Vec::new();
  if store.is_dir() {
    for dir in std::fs::read_dir(&store)? {
      let dir = dir?;
      if !dir.file_name().to_string_lossy().starts_with(MOD_PREFIX) {
        continue;
      }
      let Ok(text) = std::fs::read_to_string(dir.path().join(CONFIG_FILE)) else {
        continue;
      };
      match serde_json::from_str::<SkinSetConfig>(&text) {
        Ok(config) => sets.push(config),
        Err(error) => log::warn!(
          "[SkinSets] Ignoring unreadable {}: {error}",
          dir.path().display()
        ),
      }
    }
  }
  sets.sort_by_cached_key(|set| set.name.to_lowercase());
  Ok(sets)
}

struct Game(Arc<VpkArchive>);

impl GameFiles for Game {
  fn read(&self, path: &str) -> Option<Vec<u8>> {
    self.0.extract_entry(path).ok()
  }

  fn clips(&self) -> Vec<String> {
    self
      .0
      .list_entries()
      .into_iter()
      .filter(|p| p.ends_with(".vnmclip_c"))
      .collect()
  }
}

fn validate(config: &SkinSetConfig) -> Result<(), Error> {
  if config.name.trim().is_empty() {
    return Err(Error::InvalidInput("Give the skin set a name.".into()));
  }
  if hero_of(&config.model).is_none() {
    return Err(Error::InvalidInput(format!(
      "{} is not a hero model.",
      config.model
    )));
  }
  if config.skins.is_empty() || config.skins.len() > skin_set::MAX_SKINS {
    return Err(Error::InvalidInput(format!(
      "Choose 1 to {} skins.",
      skin_set::MAX_SKINS
    )));
  }
  if config
    .skins
    .iter()
    .filter(|s| s.kind == SkinSetSlotKind::Stock)
    .count()
    > 1
  {
    return Err(Error::InvalidInput(
      "The default skin can only be added once.".into(),
    ));
  }
  if config.trigger.kind == SkinSetTriggerKind::LookUpCrouch
    && !(5.0..=85.0).contains(&config.trigger.pitch)
  {
    return Err(Error::InvalidInput(
      "The look-up angle must be between 5 and 85 degrees.".into(),
    ));
  }
  if !config.id.is_empty() && !config.id.chars().all(|c| c.is_ascii_alphanumeric()) {
    return Err(Error::InvalidInput("Invalid skin set id.".into()));
  }
  Ok(())
}

fn donor_files(path: &Path, model: &str) -> Result<BTreeMap<String, Vec<u8>>, Error> {
  let archive = open_archive(path, None)?;
  let mut files = BTreeMap::new();
  for entry in archive.list_entries() {
    if entry == model || entry.ends_with(".vmat_c") || entry.ends_with(".vtex_c") {
      let bytes = archive
        .extract_entry(&entry)
        .map_err(|e| Error::InvalidInput(format!("{}: {e}", path.display())))?;
      files.insert(entry, bytes);
    }
  }
  Ok(files)
}

fn new_id(name: &str) -> String {
  let seed = format!(
    "{name}:{}",
    chrono::Utc::now().timestamp_nanos_opt().unwrap_or_default()
  );
  format!("{:x}", Sha256::digest(seed.as_bytes()))[..16].to_owned()
}

fn is_safe_mod_id(mod_id: &str) -> bool {
  let mut components = Path::new(mod_id).components();
  matches!(
    (components.next(), components.next()),
    (Some(Component::Normal(_)), None)
  )
}

fn vpk_replaces_model(path: &Path, model: &str) -> bool {
  if !is_directory_vpk(path) {
    return false;
  }
  let Ok(archive) = open_archive(path, None) else {
    return false;
  };
  let entries = archive.list_entries();
  !entries.iter().any(|e| e.contains("/dmm_skinset_skin")) && entries.iter().any(|e| e == model)
}

fn pick_matching_vpk(
  candidates: Vec<PathBuf>,
  saved_path: Option<&Path>,
  label: &str,
) -> Result<Option<PathBuf>, Error> {
  if candidates.is_empty() {
    return Ok(None);
  }
  if let Some(saved) = saved_path {
    if let Some(exact) = candidates.iter().find(|path| path.as_path() == saved) {
      return Ok(Some(exact.clone()));
    }
    if let Some(saved_name) = saved.file_name() {
      let mut by_name = candidates
        .iter()
        .filter(|path| path.file_name() == Some(saved_name));
      if let (Some(first), None) = (by_name.next(), by_name.next()) {
        return Ok(Some(first.clone()));
      }
    }
  }
  if candidates.len() == 1 {
    return Ok(candidates.into_iter().next());
  }
  Err(Error::InvalidInput(format!(
    "{label} has multiple VPKs for this hero; re-add it to the set."
  )))
}

fn resolve_donor_vpk(
  store: &Path,
  profile: Option<&ProfileBase>,
  model: &str,
  slot: &SkinSetSlot,
) -> Result<PathBuf, Error> {
  let saved = slot.vpk_path.as_deref().map(Path::new);
  if let Some(mod_id) = slot.mod_id.as_deref().filter(|id| !id.is_empty()) {
    if !is_safe_mod_id(mod_id) {
      return Err(Error::InvalidInput(format!(
        "Invalid mod id for {}.",
        slot.label
      )));
    }
    let profile_paths = match profile {
      Some(base) => ProfileVpkManifest::load(base)?
        .mods
        .get(mod_id)
        .map(|entry| entry.file_paths(base))
        .unwrap_or_default(),
      None => Vec::new(),
    };
    let mut profile_matches = profile_paths
      .into_iter()
      .filter(|path| vpk_replaces_model(path, model))
      .collect::<Vec<_>>();
    // Follow the manifest when disabling or reordering renames a profile choice.
    if let (Some(base), Some(directory)) = (profile, saved.and_then(Path::parent))
      && base.shard_of_dir(directory).is_some()
      && let Some(found) =
        pick_matching_vpk(std::mem::take(&mut profile_matches), saved, &slot.label)?
    {
      return Ok(found);
    }
    let store_dir = store.join(mod_id);
    let mut matches = if store_dir.is_dir() {
      walk_files(&store_dir)?
        .into_iter()
        .filter(|path| vpk_replaces_model(path, model))
        .collect::<Vec<_>>()
    } else {
      Vec::new()
    };
    if matches.is_empty() {
      matches.extend(profile_matches);
    }
    if let Some(found) = pick_matching_vpk(matches, saved, &slot.label)? {
      return Ok(found);
    }
    return Err(Error::InvalidInput(format!(
      "{} is no longer installed.",
      slot.label
    )));
  }

  let path = saved
    .map(Path::to_path_buf)
    .ok_or_else(|| Error::InvalidInput(format!("{} has no VPK.", slot.label)))?;
  if !path.is_file() {
    return Err(Error::InvalidInput(format!(
      "{} is no longer installed ({}).",
      slot.label,
      path.display()
    )));
  }
  Ok(path)
}

fn build(
  store: &Path,
  profile: Option<&ProfileBase>,
  game: Arc<VpkArchive>,
  mut config: SkinSetConfig,
) -> Result<SkinSetBuildResult, Error> {
  validate(&config)?;
  publication::recover(store)?;
  if config.id.is_empty() {
    config.id = new_id(&config.name);
  } else if !store
    .join(format!("{MOD_PREFIX}{}", config.id))
    .join(CONFIG_FILE)
    .try_exists()?
  {
    return Err(Error::InvalidInput(
      "This skin set no longer exists.".into(),
    ));
  }
  let mut skins = Vec::with_capacity(config.skins.len());
  for slot in &mut config.skins {
    match slot.kind {
      SkinSetSlotKind::Stock => skins.push(SkinEntry::Stock),
      SkinSetSlotKind::Mod => {
        let path = resolve_donor_vpk(store, profile, &config.model, slot)?;
        slot.vpk_path = Some(path.to_string_lossy().into_owned());
        skins.push(SkinEntry::Mod {
          label: slot.label.clone(),
          files: donor_files(&path, &config.model)?,
        });
      }
    }
  }
  let trigger = match config.trigger.kind {
    SkinSetTriggerKind::Crouch => Trigger::Crouch,
    SkinSetTriggerKind::LookUpCrouch => Trigger::LookUpCrouch {
      pitch_degrees: config.trigger.pitch,
    },
  };
  let started = std::time::Instant::now();
  let built = skin_set::build(
    &Game(game),
    &SkinSetRequest {
      model: config.model.clone(),
      skins,
      trigger,
      max_texture_dim: config.texture_cap.max_dim(),
    },
  )
  .map_err(|e| Error::InvalidInput(format!("Could not build the skin set: {e}")))?;

  let mod_id = format!("{MOD_PREFIX}{}", config.id);
  std::fs::create_dir_all(store)?;
  let workspace = tempfile::Builder::new()
    .prefix("local-skinsets-build-")
    .tempdir_in(store)?;
  let prepared = workspace.path().join("prepared");
  let files_dir = prepared.join("files");
  std::fs::create_dir_all(&files_dir)?;
  let staging = tempfile::tempdir_in(workspace.path())?;
  for (path, bytes) in &built.files {
    write_workspace_entry(staging.path(), path, bytes)?;
  }

  let texture_count = built.textures.len();
  for (path, bytes) in &built.textures {
    write_workspace_entry(staging.path(), path, bytes)?;
  }

  let output = files_dir.join(OUTPUT_FILE);
  let file_count = vpkmanager::pack::pack_directory(staging.path(), &output)
    .map_err(|e| Error::InvalidInput(e.to_string()))?;
  let size_bytes = std::fs::metadata(&output)?.len();

  let labels: Vec<&str> = config.skins.iter().map(|s| s.label.as_str()).collect();
  let metadata = serde_json::json!({
    "id": mod_id,
    "kind": "local",
    "name": config.name,
    "author": "Skin Sets",
    "category": "Skins",
    "description": format!("Live skin set: {}.", labels.join(" → ")),
    "createdAt": chrono::Utc::now().to_rfc3339(),
    "_schema": 1,
  });
  let to_json = |value: &serde_json::Value| {
    serde_json::to_vec_pretty(value).map_err(|e| Error::InvalidInput(e.to_string()))
  };
  publication::write(&prepared.join("metadata.json"), &to_json(&metadata)?)?;
  let config_bytes =
    serde_json::to_vec_pretty(&config).map_err(|e| Error::InvalidInput(e.to_string()))?;
  publication::write(&prepared.join(CONFIG_FILE), &config_bytes)?;
  publication::publish(store, &config.id, &prepared)?;
  let output = store.join(&mod_id).join("files").join(OUTPUT_FILE);

  log::info!(
    "[SkinSets] Built {mod_id} ({} skins, {file_count} VPK files, {size_bytes} B VPK, {texture_count} bundled textures) in {} ms",
    config.skins.len(),
    started.elapsed().as_millis()
  );
  Ok(SkinSetBuildResult {
    mod_id,
    output_path: output.to_string_lossy().into_owned(),
    skins: built
      .report
      .skins
      .into_iter()
      .map(|s| SkinSetSkinReport {
        label: s.label,
        meshes: s.meshes,
        folded_bones: s.folded_bones,
      })
      .collect(),
    model_bones: built.report.model_bones,
    animation_bones: built.report.animation_bones,
    clips: built.report.clips,
    file_count,
    size_bytes,
    texture_count,
    config,
  })
}

/// Build (or rebuild) a skin set into its self-contained local mod VPK.
#[tauri::command]
pub async fn build_skin_set(
  app: AppHandle,
  config: SkinSetConfig,
  profile_folder: Option<String>,
) -> Result<SkinSetBuildResult, Error> {
  let game = base_archive()?;
  let profile = super::state::MANAGER
    .lock()
    .map_err(|error| Error::BackgroundTaskFailed(error.to_string()))?
    .get_addons_path(profile_folder.as_deref())
    .ok();
  tauri::async_runtime::spawn_blocking(move || {
    let _write = lock_skin_set_store()?;
    let store = mods_store::dir(&app)?;
    build(&store, profile.as_ref(), game, config)
  })
  .await
  .map_err(|error| Error::BackgroundTaskFailed(error.to_string()))?
}

pub(super) fn lock_skin_set_store() -> Result<std::sync::MutexGuard<'static, ()>, Error> {
  STORE_WRITE.try_lock().map_err(|_| {
    Error::BackgroundTaskFailed(
      "Another skin set operation is in progress. Try again when it finishes.".into(),
    )
  })
}

pub(super) fn lock_if_skin_set(
  mod_id: &str,
) -> Result<Option<std::sync::MutexGuard<'static, ()>>, Error> {
  mod_id
    .starts_with(MOD_PREFIX)
    .then(lock_skin_set_store)
    .transpose()
}

fn skin_set_mod_id(id: &str) -> Result<String, Error> {
  if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric()) {
    return Err(Error::InvalidInput("Invalid skin set id.".into()));
  }
  Ok(format!("{MOD_PREFIX}{id}"))
}

#[tauri::command]
pub async fn list_skin_set_profiles(id: String) -> Result<Vec<Option<String>>, Error> {
  let mod_id = skin_set_mod_id(&id)?;
  super::state::MANAGER
    .lock()
    .map_err(|error| Error::BackgroundTaskFailed(error.to_string()))?
    .skin_set_profiles(&mod_id)
}

#[tauri::command]
pub async fn delete_skin_set(app: AppHandle, id: String) -> Result<(), Error> {
  let mod_id = skin_set_mod_id(&id)?;
  let _write = lock_skin_set_store()?;
  let store = mods_store::dir(&app)?;
  publication::recover(&store)?;
  super::state::MANAGER
    .lock()
    .map_err(|error| Error::BackgroundTaskFailed(error.to_string()))?
    .delete_saved_skin_set(&store, &mod_id)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn hero_models_are_recognised_by_matching_folder_and_file() {
    assert_eq!(
      hero_of("models/heroes_wip/drifter/drifter.vmdl_c").as_deref(),
      Some("drifter")
    );
    assert_eq!(
      hero_of("models/heroes_staging/haze/haze.vmdl_c").as_deref(),
      Some("haze")
    );
    assert_eq!(
      hero_of("models/heroes_staging/hornet_v3/hornet.vmdl_c").as_deref(),
      Some("hornet_v3")
    );
    assert_eq!(
      hero_of("models/heroes_wip/drifter/drifter_backup.vmdl_c"),
      None
    );
    assert_eq!(hero_of("models/props/crate/crate.vmdl_c"), None);
  }

  pub(super) fn config() -> SkinSetConfig {
    SkinSetConfig {
      id: String::new(),
      name: "Drifter outfits".into(),
      model: "models/heroes_wip/drifter/drifter.vmdl_c".into(),
      skins: vec![SkinSetSlot {
        kind: SkinSetSlotKind::Stock,
        label: "Default".into(),
        mod_id: None,
        vpk_path: None,
      }],
      trigger: SkinSetTrigger {
        kind: SkinSetTriggerKind::LookUpCrouch,
        pitch: 40.0,
      },
      texture_cap: SkinSetTextureCap::Max1024,
    }
  }

  #[test]
  fn validation_rejects_duplicate_stock_bad_angles_and_unsafe_ids() {
    assert!(validate(&config()).is_ok());
    let mut twice = config();
    twice.skins.push(twice.skins[0].clone());
    assert!(validate(&twice).is_err());
    let mut steep = config();
    steep.trigger.pitch = 90.0;
    assert!(validate(&steep).is_err());
    let mut unsafe_id = config();
    unsafe_id.id = "../escape".into();
    assert!(validate(&unsafe_id).is_err());
    let mut prop = config();
    prop.model = "models/props/crate/crate.vmdl_c".into();
    assert!(validate(&prop).is_err());
  }

  #[test]
  fn saved_config_defaults_texture_cap_to_1024_for_older_configs() {
    let legacy = r#"{
      "id": "abc123",
      "name": "Drifter outfits",
      "model": "models/heroes_wip/drifter/drifter.vmdl_c",
      "skins": [{ "kind": "stock", "label": "Default" }],
      "trigger": { "kind": "lookUpCrouch", "pitch": 40.0 }
    }"#;
    let loaded: SkinSetConfig = serde_json::from_str(legacy).unwrap();
    assert_eq!(loaded.texture_cap, SkinSetTextureCap::Max1024);
  }

  fn pack_donor_vpk(path: &Path, model: &str) {
    let staging = tempfile::tempdir().unwrap();
    write_workspace_entry(staging.path(), model, b"dummy").unwrap();
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    vpkmanager::pack::pack_directory(staging.path(), path).unwrap();
  }

  #[test]
  fn donor_resolution_prefers_store_and_survives_disable_or_reorder() {
    let root = tempfile::tempdir().unwrap();
    let store = root.path().join("store");
    let addons = root.path().join("citadel").join("addons");
    let base = ProfileBase::new(addons.clone()).unwrap();
    let model = "models/heroes_wip/drifter/drifter.vmdl_c";

    // Donor A lives in both store and profile addons; donor B takes over A's old pak01 slot.
    let store_a = store.join("mod-a").join("files").join("drifter_a.vpk");
    let pak01 = addons.join("pak01_dir.vpk");
    let disabled_c = addons.join("mod-c.vpk");
    pack_donor_vpk(&store_a, model);
    pack_donor_vpk(&pak01, model);
    pack_donor_vpk(&disabled_c, model);

    let mut manifest = ProfileVpkManifest::default();
    manifest.mods.insert(
      "mod-b".into(),
      crate::mod_manager::vpk_manifest::ProfileVpkManifestEntry {
        enabled: true,
        current_vpks: vec!["pak01_dir.vpk".into()],
        order: Some(0),
        ..Default::default()
      },
    );
    manifest.mods.insert(
      "mod-c".into(),
      crate::mod_manager::vpk_manifest::ProfileVpkManifestEntry {
        enabled: false,
        disabled_vpks: vec!["mod-c.vpk".into()],
        ..Default::default()
      },
    );
    manifest.save(&addons).unwrap();

    // Candidate collection uses mod-a's stable store path and mod-c's profile path.
    let candidates = collect_candidates(&store, Some(&base)).unwrap();
    let mod_a = candidates.iter().find(|c| c.mod_id == "mod-a").unwrap();
    assert_eq!(PathBuf::from(&mod_a.vpk_path), store_a);
    assert!(candidates.iter().any(|c| c.mod_id == "mod-c"));

    // Even if a saved slot still points at pak01_dir.vpk (now owned by mod-b),
    // resolving mod-a picks mod-a's store copy instead of mod-b's pak01.
    let stale_a = SkinSetSlot {
      kind: SkinSetSlotKind::Mod,
      label: "Skin A".into(),
      mod_id: Some("mod-a".into()),
      vpk_path: Some(pak01.to_string_lossy().into_owned()),
    };
    assert_eq!(
      resolve_donor_vpk(&store, Some(&base), model, &stale_a).unwrap(),
      store_a
    );

    // A store variant for the same hero must not hide or replace the selected profile VPK.
    pack_donor_vpk(&store.join("mod-b/files/alternative.vpk"), model);
    let candidates = collect_candidates(&store, Some(&base)).unwrap();
    assert_eq!(candidates.iter().filter(|c| c.mod_id == "mod-b").count(), 2);
    let selected = SkinSetSlot {
      mod_id: Some("mod-b".into()),
      ..stale_a.clone()
    };
    assert_eq!(
      resolve_donor_vpk(&store, Some(&base), model, &selected).unwrap(),
      pak01
    );

    let renamed = addons.join("mod-b_installed.vpk");
    std::fs::rename(&pak01, &renamed).unwrap();
    manifest.mark_disabled(
      "mod-b",
      vec!["mod-b_installed.vpk".into()],
      vec!["installed.vpk".into()],
    );
    manifest.save(&addons).unwrap();
    assert_eq!(
      resolve_donor_vpk(&store, Some(&base), model, &selected).unwrap(),
      renamed
    );

    // A disabled profile-only mod resolves via its manifest entry even when saved with old pak name.
    let disabled_slot = SkinSetSlot {
      kind: SkinSetSlotKind::Mod,
      label: "Skin C".into(),
      mod_id: Some("mod-c".into()),
      vpk_path: Some(pak01.to_string_lossy().into_owned()),
    };
    assert_eq!(
      resolve_donor_vpk(&store, Some(&base), model, &disabled_slot).unwrap(),
      disabled_c
    );

    // A removed mod never falls back to another mod's pak01_dir.vpk.
    let missing_slot = SkinSetSlot {
      kind: SkinSetSlotKind::Mod,
      label: "Removed".into(),
      mod_id: Some("mod-removed".into()),
      vpk_path: Some(pak01.to_string_lossy().into_owned()),
    };
    assert!(resolve_donor_vpk(&store, Some(&base), model, &missing_slot).is_err());
  }
}
