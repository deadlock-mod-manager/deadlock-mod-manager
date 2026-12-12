//! Build the Squads icon HUD from the installed game. The add-on replaces
//! the entire HUD layout, so a failed read or patch must keep it out of play.

use std::path::{Path, PathBuf};
use std::sync::LazyLock;

use serde::Serialize;
use source2_model::vpk_extract::VpkArchive;
use ts_rs::TS;

use crate::errors::Error;
use crate::mod_manager::conflicts::{ModsShippingEntry, enabled_mods_shipping};
use crate::mod_manager::shard::ProfileBase;
use crate::mod_manager::vpk_manifest::ProfileVpkManifest;
use crate::panorama::{self, LayoutError, ScriptInclude};

pub const SQUADS_HUD_FILE: &str = "squads-hud.vpk";

const HUD_LAYOUT: &str = "panorama/layout/hud.vxml_c";
const SCRIPT_RESOURCE: &str = "panorama/scripts/squads_icons.vjs_c";
const ICON_SOURCE: &str = include_str!("squads_icons.vjs");

static SCRIPT: LazyLock<Vec<u8>> =
  LazyLock::new(|| panorama::build_script(ICON_SOURCE).expect("the bundled Squads script builds"));

/// Whether the installed HUD layout can load the Squads icon script.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum SquadsHudBase {
  Current,
  /// The installed layout cannot be patched safely.
  Changed,
  /// The game's pak or its layout entry could not be read.
  Unreadable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, rename_all = "camelCase")]
#[serde(rename_all = "camelCase")]
pub struct SquadsHudCheck {
  pub base: SquadsHudBase,
  /// The library and any reusable profile copy match the current layout and script.
  pub library_copy_current: bool,
  /// Other enabled mods of the profile that ship their own HUD layout, and
  /// mounted VPKs no mod owns that do. They load before the icon HUD, so theirs
  /// is the one the game uses.
  pub hud_mods: ModsShippingEntry,
}

fn expected_layout(pak01: &Path) -> Result<Vec<u8>, LayoutError> {
  panorama::expected_layout(
    pak01,
    HUD_LAYOUT,
    ScriptInclude::Single("panorama/scripts/squads_icons.vjs"),
  )
}

pub fn write_library_copy(pak01: &Path, destination: &Path) -> Result<(), Error> {
  let layout = expected_layout(pak01)?;
  panorama::write_addon(
    destination,
    (HUD_LAYOUT, &layout),
    (SCRIPT_RESOURCE, &SCRIPT),
  )
}

fn matches_addon(path: &Path, layout: &[u8]) -> bool {
  let Ok(archive) = VpkArchive::open_in_place(path) else {
    return false;
  };
  archive.list_entries().len() == 2
    && [(HUD_LAYOUT, layout), (SCRIPT_RESOURCE, SCRIPT.as_slice())]
      .iter()
      .all(|(entry, expected)| {
        archive
          .extract_entry_limited(entry, expected.len())
          .is_ok_and(|bytes| bytes == *expected)
      })
}

// Re-enabling a mod reuses its disabled VPK before consulting the library.
fn profile_copy_current(base: &ProfileBase, mod_id: &str, layout: &[u8]) -> bool {
  let Ok(manifest) = ProfileVpkManifest::load(base) else {
    return false;
  };
  let Some(entry) = manifest.mods.get(mod_id) else {
    return false;
  };
  matches!(entry.file_paths(base).as_slice(), [path] if matches_addon(path, layout))
}

pub fn check(
  pak01: Option<&Path>,
  library_copy: Option<&Path>,
  profile: Option<&ProfileBase>,
  hud_mod_id: Option<&str>,
) -> SquadsHudCheck {
  let hud_mods = profile
    .map(|base| {
      enabled_mods_shipping(base, HUD_LAYOUT, hud_mod_id).unwrap_or_else(|error| {
        log::warn!("Could not look for mods that change the HUD: {error}");
        ModsShippingEntry::default()
      })
    })
    .unwrap_or_default();
  let (base, library_copy_current) = match pak01.map(expected_layout) {
    Some(Ok(layout)) => {
      let current = library_copy.is_some_and(|path| matches_addon(path, &layout))
        && hud_mod_id
          .is_none_or(|id| profile.is_some_and(|base| profile_copy_current(base, id, &layout)));
      (SquadsHudBase::Current, current)
    }
    Some(Err(LayoutError::Incompatible(error))) => {
      log::warn!("Could not patch the game's HUD layout: {error}");
      (SquadsHudBase::Changed, false)
    }
    Some(Err(LayoutError::Unreadable(error))) => {
      log::warn!("Could not read the game's HUD layout: {error}");
      (SquadsHudBase::Unreadable, false)
    }
    None => (SquadsHudBase::Unreadable, false),
  };
  SquadsHudCheck {
    base,
    library_copy_current,
    hud_mods,
  }
}

/// The game's main pak, where its own HUD layout lives.
pub fn game_pak01(game_path: &Path) -> PathBuf {
  game_path.join("game").join("citadel").join("pak01_dir.vpk")
}

#[cfg(test)]
mod tests {
  use std::fs;

  use super::*;
  use crate::mod_manager::shard::{ShardIndex, ShardLocator};
  use vpkmanager::source2::kv3::{self, Value};
  use vpkmanager::source2::resource::Resource;

  fn pack(output: &Path, files: &[(&str, &[u8])]) {
    let staging = tempfile::tempdir().unwrap();
    for (path, bytes) in files {
      let target = staging.path().join(path);
      fs::create_dir_all(target.parent().unwrap()).unwrap();
      fs::write(target, bytes).unwrap();
    }
    fs::create_dir_all(output.parent().unwrap()).unwrap();
    vpkmanager::pack_directory(staging.path(), output).unwrap();
  }

  fn retail_layout(panel: &str) -> Vec<u8> {
    let node = |kind: &str, key: &str, value: Value| {
      Value::Object(vec![
        ("eType".into(), Value::String(kind.into())),
        (key.into(), value),
      ])
    };
    let reference = node(
      "REFERENCE_COMPILED",
      "name",
      Value::String("hud.vcss".into()),
    );
    let styles = node(
      "STYLES",
      "vecChildren",
      Value::Array(vec![node("INCLUDE", "child", reference)]),
    );
    let panel = node("PANEL", "name", Value::String(panel.into()));
    let snippets = node("SNIPPETS", "vecChildren", Value::Array(vec![]));
    let root = node(
      "ROOT",
      "vecChildren",
      Value::Array(vec![snippets, styles, panel]),
    );
    let tree = Value::Object(vec![(
      "m_AST".into(),
      Value::Object(vec![("m_pRoot".into(), root)]),
    )]);
    let payload = kv3::encode(&tree, &kv3::Format([0; 16]));
    // Source 2 v12 header followed by one LaCo block.
    let mut resource = Vec::new();
    for field in [
      28 + payload.len() as u32,
      12,
      8,
      1,
      u32::from_le_bytes(*b"LaCo"),
      8,
      payload.len() as u32,
    ] {
      resource.extend(field.to_le_bytes());
    }
    resource.extend(payload);
    resource
  }

  fn layout_tree(bytes: &[u8]) -> Value {
    let resource = Resource::parse(bytes).unwrap();
    kv3::decode(resource.find_block(*b"LaCo").unwrap()).unwrap()
  }

  fn assert_addon(pak01: &Path, library: &Path) {
    let game = VpkArchive::open(pak01).unwrap();
    let addon = VpkArchive::open(library).unwrap();
    let mut entries = addon.list_entries();
    entries.sort();
    assert_eq!(entries, [HUD_LAYOUT, SCRIPT_RESOURCE]);
    let script = addon.extract_entry(SCRIPT_RESOURCE).unwrap();
    assert_eq!(
      Resource::parse(&script).unwrap().data_block().unwrap(),
      ICON_SOURCE.as_bytes()
    );

    let mut tree = layout_tree(&addon.extract_entry(HUD_LAYOUT).unwrap());
    let Value::Array(children) = tree
      .get_mut("m_AST")
      .unwrap()
      .get_mut("m_pRoot")
      .unwrap()
      .get_mut("vecChildren")
      .unwrap()
    else {
      panic!("no root children")
    };
    let styles = children
      .iter()
      .position(|node| node.get("eType").and_then(Value::as_str) == Some("STYLES"))
      .unwrap();
    let scripts = children.remove(styles + 1);
    let include = scripts.get("child").unwrap();
    let reference = include.get("child").unwrap();
    assert_eq!(scripts.get("eType").unwrap().as_str(), Some("SCRIPTS"));
    assert_eq!(include.get("eType").unwrap().as_str(), Some("INCLUDE"));
    assert_eq!(
      reference.get("name").unwrap().as_str(),
      Some("panorama/scripts/squads_icons.vjs")
    );
    assert_eq!(tree, layout_tree(&game.extract_entry(HUD_LAYOUT).unwrap()));
    assert!(check(Some(pak01), Some(library), None, None).library_copy_current);
  }

  #[test]
  fn a_compatible_game_update_can_rebuild_the_icon_hud() {
    let dir = tempfile::tempdir().unwrap();
    let pak = game_pak01(dir.path());
    let copy = dir.path().join("files").join(SQUADS_HUD_FILE);
    for panel in ["MinimapRevealPanel", "Whiteout"] {
      pack(&pak, &[(HUD_LAYOUT, &retail_layout(panel))]);
      let status = check(Some(&pak), Some(&copy), None, None);
      assert_eq!(status.base, SquadsHudBase::Current);
      assert!(!status.library_copy_current);
      write_library_copy(&pak, &copy).unwrap();
      assert_addon(&pak, &copy);
    }
  }

  #[test]
  fn an_unreadable_or_incompatible_game_never_replaces_the_library_copy() {
    let dir = tempfile::tempdir().unwrap();
    let pak = dir.path().join("pak01_dir.vpk");
    let copy = dir.path().join(SQUADS_HUD_FILE);
    fs::write(&copy, b"previous build").unwrap();
    let refused = |expected| {
      let status = check(Some(&pak), Some(&copy), None, None);
      assert_eq!(status.base, expected);
      assert!(!status.library_copy_current);
      assert!(write_library_copy(&pak, &copy).is_err());
      assert_eq!(fs::read(&copy).unwrap(), b"previous build");
    };
    refused(SquadsHudBase::Unreadable);
    fs::write(&pak, b"not a VPK").unwrap();
    refused(SquadsHudBase::Unreadable);
    pack(&pak, &[("panorama/layout/other.vxml_c", b"other")]);
    refused(SquadsHudBase::Unreadable);
    pack(&pak, &[(HUD_LAYOUT, b"unknown resource")]);
    refused(SquadsHudBase::Changed);
    pack(&pak, &[(HUD_LAYOUT, &retail_layout("TopBar"))]);
    let already_scripted = expected_layout(&pak).unwrap();
    pack(&pak, &[(HUD_LAYOUT, &already_scripted)]);
    refused(SquadsHudBase::Changed);
  }

  #[test]
  fn rejects_old_scripts_and_stale_enabled_or_disabled_profile_copies() {
    let dir = tempfile::tempdir().unwrap();
    let pak = game_pak01(dir.path());
    pack(&pak, &[(HUD_LAYOUT, &retail_layout("TopBar"))]);
    let library = dir.path().join(SQUADS_HUD_FILE);
    let layout = expected_layout(&pak).unwrap();
    pack(
      &library,
      &[(HUD_LAYOUT, &layout), (SCRIPT_RESOURCE, b"previous script")],
    );
    assert!(!check(Some(&pak), Some(&library), None, None).library_copy_current);
    write_library_copy(&pak, &library).unwrap();
    let base = ProfileBase::new(dir.path().join("citadel/addons/profile")).unwrap();
    let current =
      || check(Some(&pak), Some(&library), Some(&base), Some("hud")).library_copy_current;
    let mut manifest = ProfileVpkManifest::default();
    let shard = ShardIndex::new(2).unwrap();
    manifest.mark_enabled("hud", vec!["pak01_dir.vpk".into()], vec![], None, shard);
    for enabled in [true, false] {
      if !enabled {
        manifest.mark_disabled("hud", vec!["hud_squads-hud.vpk".into()], vec![]);
      }
      let path = manifest.mods["hud"].file_paths(&base).remove(0);
      pack(
        &path,
        &[(HUD_LAYOUT, b"old layout"), (SCRIPT_RESOURCE, &SCRIPT)],
      );
      manifest.save(&base).unwrap();
      assert!(!current());
      fs::copy(&library, path).unwrap();
      assert!(current());
    }
  }

  #[test]
  fn names_other_enabled_mods_that_ship_a_hud_layout() {
    let root = tempfile::tempdir().unwrap();
    let base_dir = root.path().join("citadel").join("addons").join("profile");
    fs::create_dir_all(&base_dir).unwrap();
    let base = ProfileBase::new(&base_dir).unwrap();
    pack(
      &base_dir.join("pak01_dir.vpk"),
      &[(HUD_LAYOUT, b"a hud overhaul")],
    );
    pack(
      &base_dir.join("pak02_dir.vpk"),
      &[("models/hat.vmdl_c", b"hat")],
    );
    pack(
      &base_dir.join("pak03_dir.vpk"),
      &[(HUD_LAYOUT, b"Squads HUD")],
    );
    pack(
      &base_dir.join("_disabled_pak04_dir.vpk"),
      &[(HUD_LAYOUT, b"a disabled hud overhaul")],
    );
    let mut manifest = ProfileVpkManifest::default();
    for (id, vpk) in [
      ("hud-overhaul", "pak01_dir.vpk"),
      ("hat", "pak02_dir.vpk"),
      ("squads-hud", "pak03_dir.vpk"),
    ] {
      manifest.mark_enabled(
        id,
        vec![vpk.to_string()],
        Vec::new(),
        None,
        ShardIndex::FIRST,
      );
    }
    manifest.mark_disabled(
      "disabled-hud",
      vec!["_disabled_pak04_dir.vpk".into()],
      Vec::new(),
    );
    manifest.save(&base).unwrap();

    let found = check(None, None, Some(&base), Some("squads-hud"));
    assert_eq!(found.hud_mods.mods, ["hud-overhaul"]);
    assert!(found.hud_mods.unmanaged.is_empty());
  }

  #[test]
  fn names_unmanaged_paks_with_a_hud_layout_and_skips_unreadable_ones() {
    let root = tempfile::tempdir().unwrap();
    let base_dir = root.path().join("citadel").join("addons").join("profile");
    fs::create_dir_all(&base_dir).unwrap();
    let base = ProfileBase::new(&base_dir).unwrap();
    fs::write(base_dir.join("pak01_dir.vpk"), b"not a vpk").unwrap();
    pack(
      &base_dir.join("pak02_dir.vpk"),
      &[(HUD_LAYOUT, b"a hud overhaul")],
    );
    pack(
      &base_dir.join("pak03_dir.vpk"),
      &[(HUD_LAYOUT, b"a hud the user copied in")],
    );
    pack(
      &base_dir.join("pak04_dir.vpk"),
      &[("models/hat.vmdl_c", b"hat")],
    );
    pack(
      &base_dir.join("_disabled_pak05_dir.vpk"),
      &[(HUD_LAYOUT, b"a disabled hud")],
    );
    let mut manifest = ProfileVpkManifest::default();
    for (id, vpk) in [
      ("broken", "pak01_dir.vpk"),
      ("hud-overhaul", "pak02_dir.vpk"),
    ] {
      manifest.mark_enabled(
        id,
        vec![vpk.to_string()],
        Vec::new(),
        None,
        ShardIndex::FIRST,
      );
    }
    manifest.save(&base).unwrap();

    let found = check(None, None, Some(&base), None);
    assert_eq!(found.hud_mods.mods, ["hud-overhaul"]);
    assert_eq!(
      found.hud_mods.unmanaged,
      [ShardLocator::new(ShardIndex::FIRST, "pak03_dir.vpk")]
    );
  }

  #[test]
  #[ignore = "needs an installed game"]
  fn builds_from_the_installed_game() {
    let game = std::env::var_os("DMM_GAME_PATH").expect("DMM_GAME_PATH");
    let pak = game_pak01(Path::new(&game));
    let dir = tempfile::tempdir().unwrap();
    let copy = dir.path().join(SQUADS_HUD_FILE);
    write_library_copy(&pak, &copy).unwrap();
    assert_addon(&pak, &copy);
  }
}
