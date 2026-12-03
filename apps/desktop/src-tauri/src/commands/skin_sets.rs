//! Live skin sets: several skins for one hero, cycled in game without reload.
//!
//! Each set is stored as a local mod in the mods store (`local-skinset-<id>`)
//! holding the lightweight VPK (model, skeleton, clips, graphs, isolated
//! materials), `metadata.json`, `skinset.json` (editable configuration), and
//! `textures.json` (referenced paths in the shared loose texture cache).
//! Content-addressed, mip-capped `.vtex_c` files live once under
//! `<profile addons>/dmm/t/<hash>/` and are garbage-collected when sets change
//! or are deleted.
use std::{
  collections::{BTreeMap, BTreeSet},
  io::Read as _,
  path::{Path, PathBuf},
  sync::Arc,
};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use source2_model::vpk_extract::VpkArchive;
use ts_rs::TS;
use vpkmanager::skin_set::{self, GameFiles, SkinEntry, SkinSetRequest, Trigger};

use crate::{
  app_runtime::AppHandle,
  commands::foundry::{safe_entry_relative, write_workspace_entry},
  errors::Error,
  mod_manager::{mods_store, shard::ProfileBase, vpk_manifest::ProfileVpkManifest},
  vpk_archive_cache::open_archive,
};

const MOD_PREFIX: &str = "local-skinset-";
const CONFIG_FILE: &str = "skinset.json";
const TEXTURES_FILE: &str = "textures.json";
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
  #[ts(type = "number")]
  pub texture_cache_bytes: u64,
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
  if let Some(base) = profile {
    let manifest = ProfileVpkManifest::load(base)?;
    for (mod_id, entry) in &manifest.mods {
      if mod_id.starts_with(MOD_PREFIX) {
        continue;
      }
      for path in entry.file_paths(base) {
        scan_vpk(mod_id, &path, &mut out);
      }
    }
  }
  if store.is_dir() {
    for dir in std::fs::read_dir(store)? {
      let dir = dir?;
      let mod_id = dir.file_name().to_string_lossy().into_owned();
      if mod_id.starts_with(MOD_PREFIX) || !dir.file_type()?.is_dir() {
        continue;
      }
      for path in walk_files(&dir.path()).unwrap_or_default() {
        scan_vpk(&mod_id, &path, &mut out);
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
  let store = mods_store::dir(&app)?;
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

/// Remove cached loose textures under `<addons>/dmm/t/` no longer referenced by
/// any saved skin set in `store`. Deletes nothing if a set's list is unreadable.
fn gc_texture_cache(store: &Path, addons_root: &Path) -> Result<usize, Error> {
  let cache_root = addons_root.join("dmm").join("t");
  if !cache_root.is_dir() {
    return Ok(0);
  }
  let mut keep = BTreeSet::new();
  if store.is_dir() {
    for dir in std::fs::read_dir(store)? {
      let dir = dir?;
      if !dir.file_name().to_string_lossy().starts_with(MOD_PREFIX) {
        continue;
      }
      let text = match std::fs::read_to_string(dir.path().join(TEXTURES_FILE)) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
        Err(error) => return Err(error.into()),
      };
      let paths: Vec<String> = serde_json::from_str(&text)
        .map_err(|e| Error::InvalidInput(format!("{}: {e}", dir.path().display())))?;
      keep.extend(paths.into_iter().map(|path| path.replace('\\', "/")));
    }
  }
  let mut removed = 0usize;
  for hash_dir in std::fs::read_dir(&cache_root)? {
    let hash_dir = hash_dir?;
    if !hash_dir.file_type()?.is_dir() {
      continue;
    }
    let hash_name = hash_dir.file_name().to_string_lossy().into_owned();
    let mut remaining = 0usize;
    for entry in std::fs::read_dir(hash_dir.path())? {
      let entry = entry?;
      let file_name = entry.file_name().to_string_lossy().into_owned();
      let rel = format!("dmm/t/{hash_name}/{file_name}");
      if keep.contains(&rel) {
        remaining += 1;
      } else if entry.file_type()?.is_file() && std::fs::remove_file(entry.path()).is_ok() {
        removed += 1;
      }
    }
    if remaining == 0 {
      let _ = std::fs::remove_dir(hash_dir.path());
    }
  }
  Ok(removed)
}

fn clean_texture_cache(store: &Path, addons_root: &Path) {
  match gc_texture_cache(store, addons_root) {
    Ok(0) => {}
    Ok(removed) => log::info!("[SkinSets] Cleaned up {removed} orphaned cached textures"),
    Err(error) => log::warn!("[SkinSets] Kept cached textures, cleanup failed: {error}"),
  }
}

fn build(
  store: &Path,
  addons_root: Option<&Path>,
  game: Arc<VpkArchive>,
  mut config: SkinSetConfig,
) -> Result<SkinSetBuildResult, Error> {
  validate(&config)?;
  if config.id.is_empty() {
    config.id = new_id(&config.name);
  }
  let mut skins = Vec::with_capacity(config.skins.len());
  for slot in &config.skins {
    match slot.kind {
      SkinSetSlotKind::Stock => skins.push(SkinEntry::Stock),
      SkinSetSlotKind::Mod => {
        let path = PathBuf::from(
          slot
            .vpk_path
            .as_deref()
            .ok_or_else(|| Error::InvalidInput(format!("{} has no VPK.", slot.label)))?,
        );
        if !path.is_file() {
          return Err(Error::InvalidInput(format!(
            "{} is no longer installed ({}).",
            slot.label,
            path.display()
          )));
        }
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
  let mod_dir = store.join(&mod_id);
  let files_dir = mod_dir.join("files");
  std::fs::create_dir_all(&files_dir)?;
  let staging = tempfile::tempdir_in(&mod_dir)?;
  for (path, bytes) in &built.files {
    write_workspace_entry(staging.path(), path, bytes)?;
  }

  let texture_count = built.textures.len();
  let texture_cache_bytes = built.report.texture_bytes as u64;
  let mut cached_paths = Vec::new();
  if let Some(addons) = addons_root {
    for (path, bytes) in &built.textures {
      let target = addons.join(safe_entry_relative(path)?);
      let already_cached = std::fs::metadata(&target)
        .map(|meta| meta.len() == bytes.len() as u64)
        .unwrap_or(false);
      if !already_cached {
        write_workspace_entry(addons, path, bytes)?;
      }
      cached_paths.push(path.clone());
    }
  } else {
    for (path, bytes) in &built.textures {
      write_workspace_entry(staging.path(), path, bytes)?;
    }
  }

  let output = files_dir.join(OUTPUT_FILE);
  let temporary = tempfile::NamedTempFile::new_in(&files_dir)?;
  let file_count = vpkmanager::pack::pack_directory(staging.path(), temporary.path())
    .map_err(|e| Error::InvalidInput(e.to_string()))?;
  temporary.persist(&output).map_err(|e| e.error)?;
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
  std::fs::write(mod_dir.join("metadata.json"), to_json(&metadata)?)?;
  std::fs::write(
    mod_dir.join(CONFIG_FILE),
    serde_json::to_vec_pretty(&config).map_err(|e| Error::InvalidInput(e.to_string()))?,
  )?;
  std::fs::write(
    mod_dir.join(TEXTURES_FILE),
    serde_json::to_vec_pretty(&cached_paths).map_err(|e| Error::InvalidInput(e.to_string()))?,
  )?;

  if let Some(addons) = addons_root {
    clean_texture_cache(store, addons);
  }

  log::info!(
    "[SkinSets] Built {mod_id} ({} skins, {file_count} VPK files, {size_bytes} B VPK, {texture_count} cached textures, {texture_cache_bytes} B cache) in {} ms",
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
    texture_cache_bytes,
    config,
  })
}

/// Build (or rebuild) a skin set into its local mod and write deduplicated
/// textures to the active profile's loose `dmm/t/` cache.
#[tauri::command]
pub async fn build_skin_set(
  app: AppHandle,
  config: SkinSetConfig,
  profile_folder: Option<String>,
) -> Result<SkinSetBuildResult, Error> {
  let store = mods_store::dir(&app)?;
  let game = base_archive()?;
  let addons_root = super::state::MANAGER
    .lock()
    .map_err(|error| Error::BackgroundTaskFailed(error.to_string()))?
    .get_addons_path(profile_folder.as_deref())
    .ok()
    .map(|base| base.to_path_buf());
  tauri::async_runtime::spawn_blocking(move || build(&store, addons_root.as_deref(), game, config))
    .await
    .map_err(|error| Error::BackgroundTaskFailed(error.to_string()))?
}

/// Delete a saved skin set from the mods store and prune any cached textures no
/// longer referenced by remaining sets.
#[tauri::command]
pub async fn delete_skin_set(
  app: AppHandle,
  id: String,
  profile_folder: Option<String>,
) -> Result<(), Error> {
  if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric()) {
    return Err(Error::InvalidInput("Invalid skin set id.".into()));
  }
  let store = mods_store::dir(&app)?;
  let mod_dir = store.join(format!("{MOD_PREFIX}{id}"));
  if mod_dir.is_dir() {
    std::fs::remove_dir_all(&mod_dir)?;
  }
  if let Ok(base) = super::state::MANAGER
    .lock()
    .map_err(|error| Error::BackgroundTaskFailed(error.to_string()))?
    .get_addons_path(profile_folder.as_deref())
  {
    clean_texture_cache(&store, &base);
  }
  Ok(())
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

  fn config() -> SkinSetConfig {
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

  #[test]
  fn gc_removes_only_unreferenced_cached_textures() {
    let root = tempfile::tempdir().unwrap();
    let store = root.path().join("store");
    let addons = root.path().join("addons");
    let set_dir = store.join("local-skinset-abc");
    std::fs::create_dir_all(&set_dir).unwrap();
    std::fs::write(set_dir.join(TEXTURES_FILE), r#"["dmm/t/aaaa/kept.vtex_c"]"#).unwrap();
    write_workspace_entry(&addons, "dmm/t/aaaa/kept.vtex_c", b"1").unwrap();
    write_workspace_entry(&addons, "dmm/t/bbbb/orphan.vtex_c", b"2").unwrap();

    let removed = gc_texture_cache(&store, &addons).unwrap();
    assert_eq!(removed, 1);
    assert!(addons.join("dmm/t/aaaa/kept.vtex_c").is_file());
    assert!(!addons.join("dmm/t/bbbb/orphan.vtex_c").exists());
    assert!(!addons.join("dmm/t/bbbb").exists());

    std::fs::write(set_dir.join(TEXTURES_FILE), "not json").unwrap();
    assert!(gc_texture_cache(&store, &addons).is_err());
    assert!(addons.join("dmm/t/aaaa/kept.vtex_c").is_file());
  }
}
