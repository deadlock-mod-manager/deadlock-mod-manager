use crate::commands::state::MANAGER;
use crate::errors::Error;
use crate::mod_manager::{shard::ProfileBase, vpk_manifest::ProfileVpkManifest};
use hero_parser::HeroDetectionResult;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use ts_rs::TS;

static HERO_CACHE: LazyLock<hero_parser::VpkEntryCache> =
  LazyLock::new(hero_parser::VpkEntryCache::new);

#[tauri::command]
pub fn clear_vpk_entry_cache() {
  let count = HERO_CACHE.clear();
  log::info!("VPK entry cache cleared ({count} entries removed)");
}

fn collect_vpk_files_recursive(dir: &PathBuf, out: &mut Vec<PathBuf>) {
  let Ok(entries) = std::fs::read_dir(dir) else {
    return;
  };
  for entry in entries.filter_map(|e| e.ok()) {
    let path = entry.path();
    if path.is_dir() {
      collect_vpk_files_recursive(&path, out);
    } else if path.extension().and_then(|e| e.to_str()) == Some("vpk") {
      out.push(path);
    }
  }
}

fn profile_bases(addons_root: &Path) -> Vec<PathBuf> {
  let mut bases = vec![addons_root.to_path_buf()];
  if let Ok(entries) = std::fs::read_dir(addons_root) {
    bases.extend(
      entries
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.path())
        .filter(|path| path.is_dir()),
    );
  }
  bases
}

struct IndexedAddonsProfiles {
  profiles: Vec<(ProfileBase, Option<ProfileVpkManifest>)>,
  vpk_files: Vec<(String, PathBuf)>,
}

impl IndexedAddonsProfiles {
  fn scan(addons_root: &Path) -> Self {
    let bases = profile_bases(addons_root);
    let mut profiles = Vec::with_capacity(bases.len());
    let mut vpk_files = Vec::new();
    for base_path in bases {
      if let Ok(base) = ProfileBase::new(&base_path) {
        let manifest = ProfileVpkManifest::load(&base_path).ok();
        profiles.push((base, manifest));
      }
      if let Ok(entries) = std::fs::read_dir(&base_path) {
        for entry in entries.filter_map(|entry| entry.ok()) {
          let path = entry.path();
          if path.extension().and_then(|extension| extension.to_str()) == Some("vpk")
            && let Some(file_name) = path.file_name().and_then(|name| name.to_str())
          {
            vpk_files.push((file_name.to_owned(), path));
          }
        }
      }
    }
    Self {
      profiles,
      vpk_files,
    }
  }

  fn collect_for_mod(&self, mod_id: &str, known_vpks: &[String], out: &mut Vec<PathBuf>) {
    let mut found_manifest_entry = false;
    let mut found = std::collections::BTreeSet::new();

    for (base, manifest) in &self.profiles {
      let Some(manifest) = manifest else {
        continue;
      };
      let Some(entry) = manifest.mods.get(mod_id) else {
        continue;
      };
      found_manifest_entry = true;
      for path in entry.file_paths(base) {
        if path.is_file() {
          found.insert(path);
        }
      }
    }

    if !found_manifest_entry {
      for (base, _) in &self.profiles {
        for (_, dir) in base.existing_shards() {
          for vpk in known_vpks {
            let Some(filename) = Path::new(vpk).file_name() else {
              continue;
            };
            let path = dir.join(filename);
            if path.is_file() {
              found.insert(path);
            }
          }
        }
      }
    }

    let prefix = format!("{mod_id}_");
    for (file_name, path) in &self.vpk_files {
      if file_name.starts_with(&prefix) {
        found.insert(path.clone());
      }
    }
    out.extend(found);
  }
}

fn collect_game_vpks_for_mod(
  addons_root: &Path,
  mod_id: &str,
  known_vpks: &[String],
  out: &mut Vec<PathBuf>,
) {
  IndexedAddonsProfiles::scan(addons_root).collect_for_mod(mod_id, known_vpks, out);
}

fn collect_vpk_files_for_mod(mod_id: &str, installed_vpks: Option<Vec<String>>) -> Vec<PathBuf> {
  let mut vpk_files: Vec<PathBuf> = Vec::new();

  let mod_manager = MANAGER.lock().unwrap();
  if let Some(game_path) = mod_manager.get_steam_manager().get_game_path() {
    let addons_path = game_path.join("game").join("citadel").join("addons");
    if addons_path.exists() {
      let repo_vpks = mod_manager
        .get_mod_repository()
        .get_mod(mod_id)
        .map(|m| m.installed_vpks.clone());
      let known_vpks = repo_vpks
        .filter(|v| !v.is_empty())
        .or(installed_vpks)
        .unwrap_or_default();
      collect_game_vpks_for_mod(&addons_path, mod_id, &known_vpks, &mut vpk_files);
    }
  }
  let mods_store = mod_manager.get_mods_store_path().ok();
  drop(mod_manager);

  if let Some(mods_store) = mods_store {
    let mod_data_path = mods_store.join(mod_id);
    if mod_data_path.exists() {
      collect_vpk_files_recursive(&mod_data_path, &mut vpk_files);
    }
  }

  vpk_files
}

#[tauri::command]
pub async fn detect_mod_hero(
  mod_id: String,
  installed_vpks: Option<Vec<String>>,
) -> Result<HeroDetectionResult, Error> {
  tauri::async_runtime::spawn_blocking(move || {
    log::info!("Detecting hero for mod: {mod_id}");
    let vpk_files = collect_vpk_files_for_mod(&mod_id, installed_vpks);
    log::info!("Found {} VPK file(s) for mod {mod_id}", vpk_files.len());

    let result = hero_parser::detect_hero_from_vpk_files(&vpk_files, &HERO_CACHE);
    log::info!(
      "Hero detection result for mod {mod_id}: hero={:?}, category={}, internal_names={:?}",
      result.hero,
      result.category,
      result.internal_names
    );

    Ok(result)
  })
  .await
  .map_err(|e| Error::BackgroundTaskFailed(e.to_string()))?
}

/// What one VPK of a custom mod changes, read from its file list before import.
#[derive(Debug, Default, Serialize, TS)]
#[ts(export, rename_all = "camelCase")]
#[serde(rename_all = "camelCase")]
pub struct LocalPartContents {
  pub file_path: String,
  /// False when the file could not be read as a VPK.
  pub readable: bool,
  pub hero: Option<String>,
  /// True when the part's models or materials name the hero, as a skin's do.
  pub reskins_hero: bool,
  pub models: u32,
  pub particles: u32,
  pub ability_sounds: u32,
  pub voice_lines: u32,
  pub weapon_sounds: u32,
  pub other_sounds: u32,
  pub hud_files: u32,
  /// The maps the part ships, by the name the `map` console command takes.
  pub map_names: Vec<String>,
}

impl LocalPartContents {
  fn count(&mut self, path: &str) {
    if path.ends_with(".vmdl_c") {
      self.models += 1;
    } else if path.ends_with(".vpcf_c") {
      self.particles += 1;
    } else if path.ends_with(".vsnd_c") {
      let bucket = if path.starts_with("sounds/abilities/") {
        &mut self.ability_sounds
      } else if path.starts_with("sounds/vo/") || path.starts_with("sounds/voice/") {
        &mut self.voice_lines
      } else if path.starts_with("sounds/weapons/") {
        &mut self.weapon_sounds
      } else {
        &mut self.other_sounds
      };
      *bucket += 1;
    }
    if path.starts_with("panorama/") {
      self.hud_files += 1;
    }
    // Skins ship their hero-select scene under maps/ui/; a map mod ships the
    // map's own VPK.
    if path.starts_with("maps/") && !path.starts_with("maps/ui/") {
      let name = path
        .strip_suffix(".vpk")
        .and_then(|stem| stem.rsplit('/').next());
      if let Some(name) = name.filter(|name| !self.map_names.iter().any(|known| known == name)) {
        self.map_names.push(name.to_string());
      }
    }
  }
}

fn part_contents(path: &Path) -> LocalPartContents {
  let mut contents = LocalPartContents {
    file_path: path.to_string_lossy().into_owned(),
    ..LocalPartContents::default()
  };
  let Some(entries) = HERO_CACHE.get_or_parse(path) else {
    return contents;
  };
  contents.readable = true;
  let detection = hero_parser::detect_hero(&entries);
  contents.reskins_hero = detection.category == "hero";
  contents.hero = detection.hero_display;
  for entry in entries.iter() {
    contents.count(&entry.full_path);
  }
  contents
}

/// Reads the VPKs a custom mod is about to be imported from, so the import
/// dialog can suggest a category and say what each part changes.
#[tauri::command]
pub async fn inspect_local_mod_files(
  file_paths: Vec<String>,
) -> Result<Vec<LocalPartContents>, Error> {
  tauri::async_runtime::spawn_blocking(move || {
    file_paths
      .iter()
      .map(|path| part_contents(Path::new(path)))
      .collect()
  })
  .await
  .map_err(|e| Error::BackgroundTaskFailed(e.to_string()))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModDetectionRequest {
  pub mod_id: String,
  pub installed_vpks: Option<Vec<String>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModDetectionResponse {
  pub mod_id: String,
  pub result: HeroDetectionResult,
}

#[tauri::command]
pub async fn detect_mod_heroes_batch(
  mods: Vec<ModDetectionRequest>,
) -> Result<Vec<ModDetectionResponse>, Error> {
  let (game_path, mods_store, prepared) = {
    let mod_manager = MANAGER.lock().unwrap();
    let game_path = mod_manager.get_steam_manager().get_game_path().cloned();
    let mods_store = mod_manager.get_mods_store_path().ok();
    let prepared: Vec<(String, Vec<String>)> = mods
      .into_iter()
      .map(|req| {
        let repo_vpks = mod_manager
          .get_mod_repository()
          .get_mod(&req.mod_id)
          .map(|m| m.installed_vpks.clone());
        let known_vpks = repo_vpks
          .filter(|v| !v.is_empty())
          .or(req.installed_vpks)
          .unwrap_or_default();
        (req.mod_id, known_vpks)
      })
      .collect();
    (game_path, mods_store, prepared)
  };

  log::info!("Batch hero detection for {} mods", prepared.len());

  let results = tauri::async_runtime::spawn_blocking(move || {
    let indexed = game_path
      .as_ref()
      .map(|gp| gp.join("game").join("citadel").join("addons"))
      .filter(|addons_path| addons_path.exists())
      .map(|addons_path| IndexedAddonsProfiles::scan(&addons_path));

    let items: Vec<hero_parser::BatchDetectionItem> = prepared
      .into_iter()
      .map(|(mod_id, known_vpks)| {
        let mut vpk_files: Vec<PathBuf> = Vec::new();
        if let Some(ref indexed) = indexed {
          indexed.collect_for_mod(&mod_id, &known_vpks, &mut vpk_files);
        }
        if let Some(ref mods_store) = mods_store {
          let mod_data_path = mods_store.join(&mod_id);
          if mod_data_path.exists() {
            collect_vpk_files_recursive(&mod_data_path, &mut vpk_files);
          }
        }
        hero_parser::BatchDetectionItem {
          id: mod_id,
          vpk_paths: vpk_files,
        }
      })
      .collect();

    hero_parser::detect_heroes_batch(items, &HERO_CACHE)
  })
  .await
  .map_err(|e| Error::BackgroundTaskFailed(e.to_string()))?;

  log::info!("Batch hero detection complete: {} results", results.len());

  Ok(
    results
      .into_iter()
      .map(|r| ModDetectionResponse {
        mod_id: r.id,
        result: r.result,
      })
      .collect(),
  )
}

#[cfg(test)]
mod local_part_tests {
  use super::LocalPartContents;

  #[test]
  fn map_names_come_from_the_map_vpk_not_a_skins_hero_scene() {
    let mut part = LocalPartContents::default();
    for path in [
      "maps/ui/hero_prefabs/necro.vpk",
      "maps/street_test.vpk",
      "maps/street_test/entities/lights.vmdl_c",
    ] {
      part.count(path);
    }
    assert_eq!(part.map_names, ["street_test"]);
  }
}
