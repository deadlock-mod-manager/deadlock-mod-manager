//! A manual case these tests cannot cover: whether the game really prefers the
//! map's files over a skin pak mounted at launch, which hiding relies on.

mod apply;
mod contents;
mod files;
mod lifecycle;
mod log_gate;
mod record;
mod resolve;

use std::collections::BTreeMap;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use source2_model::vpk_extract::VpkArchive;

use super::apply::{OverlayEnv, apply, is_transient};
use super::files::{
  OVERLAY_DIR, TEMP_FILE, WORK_PREFIX, install, is_overlay_path, original_map, overlay_path,
  pending_path, profile_addons, work_root,
};
use super::lifecycle::{remove_all, status, sweep_before_launch};
use super::log_gate::{FAILURE_LOG_EVERY, failure_log_due};
use super::record::{BuildFailure, BuiltOverlay, FailedBuild, MapState, RECORD_FILE, Record};
use super::resolve::{Resolved, swappable_skins};
use super::space::{self, SpaceProbe};
use super::*;
use crate::errors::Error;
use crate::mod_manager::shard::ShardIndex;
use crate::mod_manager::vpk_manifest::ProfileVpkManifest;
use crate::squads::hud::game_pak01;

fn addons_dir(game: &Path) -> PathBuf {
  profile_addons(game, None).unwrap()
}

/// The recorded state of one map's overlay.
fn map_state(record: &Path, map: SquadsOverlayMap) -> MapState {
  Record::load(record)
    .unwrap()
    .maps
    .remove(&map)
    .unwrap_or_default()
}

fn has_failure(record: &Path, map: SquadsOverlayMap) -> bool {
  map_state(record, map).last_failure.is_some()
}

fn no_failures(record: &Path) -> bool {
  !SquadsOverlayMap::ALL
    .into_iter()
    .any(|map| has_failure(record, map))
}

const MAP_FILES: &[(&str, &[u8])] = &[
  ("maps/start/world.vwrld_c", b"world"),
  ("materials/map/floor.vmat_c", b"floor"),
];

const HIDEOUT_FILES: &[(&str, &[u8])] = &[
  ("maps/dl_hideout/world.vwrld_c", b"hideout world"),
  ("materials/hideout/wall.vmat_c", b"wall"),
];

/// A VPK's file paths and contents.
type Files<'a> = &'a [(&'a str, &'a [u8])];

struct Fixture {
  _temp: tempfile::TempDir,
  game: PathBuf,
  record: PathBuf,
}

fn pack(path: &Path, files: &[(&str, &[u8])]) {
  let tree = tempfile::tempdir().unwrap();
  for (name, bytes) in files {
    let file = tree.path().join(name);
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(file, bytes).unwrap();
  }
  fs::create_dir_all(path.parent().unwrap()).unwrap();
  vpkmanager::pack_directory(tree.path(), path).unwrap();
}

fn fixture() -> Fixture {
  let temp = tempfile::tempdir().unwrap();
  let game = temp.path().join("Deadlock");
  pack(&original_map(&game, SquadsOverlayMap::Start), MAP_FILES);
  pack(
    &original_map(&game, SquadsOverlayMap::DlHideout),
    HIDEOUT_FILES,
  );
  pack(&game_pak01(&game), VANILLA);
  fs::create_dir_all(addons_dir(&game).join("profile_a")).unwrap();
  let record = temp.path().join("appdata").join(RECORD_FILE);
  Fixture {
    _temp: temp,
    game,
    record,
  }
}

impl Fixture {
  fn addons(&self, profile: Option<&str>) -> PathBuf {
    profile.map_or_else(
      || addons_dir(&self.game),
      |p| addons_dir(&self.game).join(p),
    )
  }

  /// A downloaded skin: `<addons>/<id>_skin.vpk`.
  fn skin(
    &self,
    profile: Option<&str>,
    mod_id: &str,
    files: &[(&str, &[u8])],
  ) -> SquadsOverlaySkin {
    pack(
      &self.addons(profile).join(format!("{mod_id}_skin.vpk")),
      files,
    );
    SquadsOverlaySkin {
      mod_id: mod_id.to_string(),
      vpk_names: Vec::new(),
    }
  }

  /// A skin enabled in the profile: the game mounted it at launch.
  fn mount(&self, profile: Option<&str>, mod_id: &str, files: &[(&str, &[u8])]) {
    let name = format!("pak{mod_id}_dir.vpk");
    self.mount_paks(profile, mod_id, &[(name.as_str(), files)]);
  }

  /// A mod enabled as several paks, listed in the manifest in this order.
  fn mount_paks(&self, profile: Option<&str>, mod_id: &str, paks: &[(&str, Files)]) {
    let addons = self.addons(profile);
    for (name, files) in paks {
      pack(&addons.join(name), files);
    }
    let names = paks.iter().map(|(name, _)| (*name).to_string()).collect();
    let mut manifest = ProfileVpkManifest::load(&addons).unwrap();
    manifest.mark_enabled(mod_id, names, Vec::new(), None, ShardIndex::FIRST);
    manifest.save(&addons).unwrap();
  }

  fn store(&self) -> PathBuf {
    self.record.with_file_name("mods")
  }

  fn apply_with(
    &self,
    profile: Option<&str>,
    map: SquadsOverlayMap,
    wanted: Wanted,
    space: SpaceProbe,
  ) -> Result<SquadsOverlayOutcome, Error> {
    let store = self.store();
    let env = OverlayEnv {
      game_path: &self.game,
      record_path: &self.record,
      store: &store,
      space,
    };
    apply(&env, profile, map, wanted)
  }

  fn try_apply(
    &self,
    profile: Option<&str>,
    skins: &[SquadsOverlaySkin],
    hidden: &[String],
  ) -> Result<SquadsOverlayOutcome, Error> {
    self.apply_with(
      profile,
      SquadsOverlayMap::Start,
      Wanted {
        skins,
        hidden,
        native_cards: false,
      },
      &space::disk_volume,
    )
  }

  fn apply_hideout(
    &self,
    profile: Option<&str>,
    skins: &[SquadsOverlaySkin],
  ) -> SquadsOverlayOutcome {
    self
      .apply_with(
        profile,
        SquadsOverlayMap::DlHideout,
        Wanted {
          skins,
          hidden: &[],
          native_cards: false,
        },
        &space::disk_volume,
      )
      .unwrap()
  }

  fn hideout(&self, profile: Option<&str>) -> PathBuf {
    overlay_path(&self.game, profile, SquadsOverlayMap::DlHideout).unwrap()
  }

  fn apply(&self, profile: Option<&str>, skins: &[SquadsOverlaySkin]) -> SquadsOverlayOutcome {
    self.try_apply(profile, skins, &[]).unwrap()
  }

  fn apply_hiding(
    &self,
    profile: Option<&str>,
    skins: &[SquadsOverlaySkin],
    hidden: &[&str],
  ) -> SquadsOverlayOutcome {
    let hidden: Vec<String> = hidden.iter().map(ToString::to_string).collect();
    self.try_apply(profile, skins, &hidden).unwrap()
  }

  fn apply_cards(
    &self,
    profile: Option<&str>,
    skins: &[SquadsOverlaySkin],
    hidden: &[&str],
    native_cards: bool,
  ) -> SquadsOverlayOutcome {
    let hidden: Vec<String> = hidden.iter().map(ToString::to_string).collect();
    self
      .apply_with(
        profile,
        SquadsOverlayMap::Start,
        Wanted {
          skins,
          hidden: &hidden,
          native_cards,
        },
        &space::disk_volume,
      )
      .unwrap()
  }

  /// The overlay's entries but DMM's marker.
  fn entries(&self, profile: Option<&str>) -> Vec<String> {
    let mut entries = VpkArchive::open(&self.overlay(profile))
      .unwrap()
      .list_entries();
    entries.retain(|entry| entry != build::MARKER);
    entries.sort();
    entries
  }

  fn entry(&self, profile: Option<&str>, path: &str) -> Vec<u8> {
    VpkArchive::open(&self.overlay(profile))
      .unwrap()
      .extract_entry(path)
      .unwrap()
  }

  fn overlay(&self, profile: Option<&str>) -> PathBuf {
    overlay_path(&self.game, profile, SquadsOverlayMap::Start).unwrap()
  }

  fn files(&self) -> BTreeMap<PathBuf, Vec<u8>> {
    fn walk(dir: &Path, out: &mut BTreeMap<PathBuf, Vec<u8>>) {
      for entry in fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
          walk(&path, out);
        } else {
          out.insert(path.clone(), fs::read(&path).unwrap());
        }
      }
    }
    let mut out = BTreeMap::new();
    walk(self._temp.path(), &mut out);
    out.retain(|path, _| !path.starts_with(self.record.parent().unwrap()));
    out
  }
}

fn refused(reason: SquadsOverlayRefusal) -> SquadsOverlayOutcome {
  SquadsOverlayOutcome::Refused { reason }
}

const HERO: &[(&str, &[u8])] = &[
  ("models/heroes/hero/hero.vmdl_c", b"model"),
  ("materials/heroes/hero/skin.vmat_c", b"material"),
  ("panorama/images/heroes/hero_card.png", b"card"),
  ("panorama/layout/hud.vxml_c", b"layout"),
  ("sounds/hero/voice.vsnd_c", b"voice"),
];

/// The base game's pak01.
const VANILLA: &[(&str, &[u8])] = &[
  ("models/heroes/hero/hero.vmdl_c", b"vanilla model"),
  ("materials/heroes/hero/skin.vmat_c", b"vanilla material"),
  ("panorama/images/heroes/hero_card.png", b"vanilla card"),
  ("sounds/hero/voice.vsnd_c", b"vanilla voice"),
];

/// The hero's skin mounted at launch.
const LAUNCH_SKIN: &[(&str, &[u8])] = &[
  ("models/heroes/hero/hero.vmdl_c", b"launch model"),
  ("materials/heroes/hero/skin.vmat_c", b"launch material"),
  (
    "materials/heroes/hero/added.vmat_c",
    b"not in the base game",
  ),
  ("sounds/hero/voice.vsnd_c", b"launch voice"),
];

/// The map files plus the base game's files of `LAUNCH_SKIN`.
const HIDDEN_LAUNCH_SKIN: [&str; 5] = [
  "maps/start/world.vwrld_c",
  "materials/heroes/hero/skin.vmat_c",
  "materials/map/floor.vmat_c",
  "models/heroes/hero/hero.vmdl_c",
  "sounds/hero/voice.vsnd_c",
];

const MODEL: &str = "models/heroes/hero/hero.vmdl_c";
