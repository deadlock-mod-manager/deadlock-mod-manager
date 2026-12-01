//! A manual case these tests cannot cover: whether the game really prefers the
//! map's files over a skin pak mounted at launch, which hiding relies on.

use super::*;
use crate::mod_manager::shard::ShardIndex;
use source2_model::vpk_extract::VpkArchive;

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
  pack(&vanilla_pak(&game), VANILLA);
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

  fn try_apply(
    &self,
    profile: Option<&str>,
    skins: &[SquadsOverlaySkin],
    hidden: &[String],
  ) -> Result<SquadsOverlayOutcome, Error> {
    apply(
      &self.game,
      &self.record,
      &self.store(),
      profile,
      SquadsOverlayMap::Start,
      Wanted { skins, hidden },
      &space::disk_volume,
    )
  }

  fn apply_hideout(
    &self,
    profile: Option<&str>,
    skins: &[SquadsOverlaySkin],
  ) -> SquadsOverlayOutcome {
    apply(
      &self.game,
      &self.record,
      &self.store(),
      profile,
      SquadsOverlayMap::DlHideout,
      Wanted { skins, hidden: &[] },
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

#[test]
fn applies_only_cosmetic_files_with_the_map_intact() {
  let fixture = fixture();
  let skin = fixture.skin(Some("profile_a"), "100", HERO);

  assert_eq!(
    fixture.apply(Some("profile_a"), &[skin]),
    SquadsOverlayOutcome::Applied
  );

  let overlay = VpkArchive::open(&fixture.overlay(Some("profile_a"))).unwrap();
  let mut entries = overlay.list_entries();
  entries.sort();
  assert_eq!(
    entries,
    [
      build::MARKER,
      "maps/start/world.vwrld_c",
      "materials/heroes/hero/skin.vmat_c",
      "materials/map/floor.vmat_c",
      "models/heroes/hero/hero.vmdl_c",
      "panorama/images/heroes/hero_card.png",
      "sounds/hero/voice.vsnd_c",
    ]
  );
  for (path, bytes) in MAP_FILES {
    assert_eq!(overlay.extract_entry(path).unwrap(), *bytes);
  }
}

#[test]
fn unchanged_skins_do_not_rewrite_the_overlay() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  assert_eq!(
    fixture.apply(None, std::slice::from_ref(&skin)),
    SquadsOverlayOutcome::Applied
  );
  let overlay = fixture.overlay(None);
  let written = fs::metadata(&overlay).unwrap().modified().unwrap();

  assert_eq!(
    fixture.apply(None, std::slice::from_ref(&skin)),
    SquadsOverlayOutcome::Unchanged
  );
  assert_eq!(fs::metadata(&overlay).unwrap().modified().unwrap(), written);

  fs::remove_file(&overlay).unwrap();
  assert_eq!(fixture.apply(None, &[skin]), SquadsOverlayOutcome::Applied);
}

#[test]
fn a_skin_updated_in_place_rebuilds_the_overlay() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  assert_eq!(
    fixture.apply(None, std::slice::from_ref(&skin)),
    SquadsOverlayOutcome::Applied
  );

  fixture.skin(
    None,
    "100",
    &[("models/heroes/hero/hero.vmdl_c", b"new model, longer")],
  );
  assert_eq!(fixture.apply(None, &[skin]), SquadsOverlayOutcome::Applied);
  let overlay = VpkArchive::open(&fixture.overlay(None)).unwrap();
  assert_eq!(
    overlay
      .extract_entry("models/heroes/hero/hero.vmdl_c")
      .unwrap(),
    b"new model, longer"
  );
  assert!(!overlay.contains_entry("materials/heroes/hero/skin.vmat_c"));
}

#[test]
fn a_game_update_that_keeps_skins_apart_rebuilds_the_overlay() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  fixture.apply(None, std::slice::from_ref(&skin));

  let updated: &[(&str, &[u8])] = &[
    ("maps/start/world.vwrld_c", b"updated world"),
    ("materials/map/wall.vmat_c", b"wall"),
  ];
  pack(
    &original_map(&fixture.game, SquadsOverlayMap::Start),
    updated,
  );
  assert_eq!(fixture.apply(None, &[skin]), SquadsOverlayOutcome::Applied);
  let overlay = VpkArchive::open(&fixture.overlay(None)).unwrap();
  for (path, bytes) in updated {
    assert_eq!(overlay.extract_entry(path).unwrap(), *bytes);
  }
  assert!(!overlay.contains_entry("materials/map/floor.vmat_c"));
}

#[test]
fn a_refused_build_is_not_redone_until_a_skin_changes() {
  let fixture = fixture();
  let first = fixture.skin(None, "100", HERO);
  let second = fixture.skin(None, "200", &[("models/heroes/hero/hero.vmdl_c", b"other")]);
  let skins = [first, second];
  let collision = refused(SquadsOverlayRefusal::SkinCollision {
    path: "models/heroes/hero/hero.vmdl_c".into(),
  });
  assert_eq!(fixture.apply(None, &skins), collision);

  // A cached outcome comes back as recorded, so this one proves no rebuild ran.
  let mut record = Record::load(&fixture.record).unwrap();
  let (fingerprint, _) = record.failed_builds["start.vpk"].clone();
  record.failed_builds.insert(
    "start.vpk".into(),
    (fingerprint, Ok(SquadsOverlayRefusal::TooLarge)),
  );
  record.save(&fixture.record).unwrap();
  assert_eq!(
    fixture.apply(None, &skins),
    refused(SquadsOverlayRefusal::TooLarge)
  );
  assert!(!fixture.overlay(None).exists());

  fixture.skin(
    None,
    "200",
    &[("models/heroes/other/other.vmdl_c", b"other")],
  );
  assert_eq!(fixture.apply(None, &skins), SquadsOverlayOutcome::Applied);
  assert!(
    Record::load(&fixture.record)
      .unwrap()
      .failed_builds
      .is_empty()
  );
}

#[test]
fn a_failed_build_is_remembered_until_a_skin_changes() {
  let fixture = fixture();
  let path = fixture.addons(None).join("100_skin.vpk");
  fs::write(&path, b"not a vpk").unwrap();
  let skin = SquadsOverlaySkin {
    mod_id: "100".into(),
    vpk_names: Vec::new(),
  };
  let apply = || fixture.try_apply(None, std::slice::from_ref(&skin), &[]);

  assert!(apply().is_err());
  let failed = Record::load(&fixture.record).unwrap().failed_builds;
  assert!(matches!(failed.get("start.vpk"), Some((_, Err(_)))));
  assert!(apply().is_err());
  assert_eq!(Record::load(&fixture.record).unwrap().failed_builds, failed);

  fixture.skin(None, "100", HERO);
  assert_eq!(apply().unwrap(), SquadsOverlayOutcome::Applied);
}

#[test]
fn a_removal_lets_a_refused_build_run_again() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", &[("materials/map/floor.vmat_c", b"other")]);
  fixture.apply(None, std::slice::from_ref(&skin));
  assert!(
    !Record::load(&fixture.record)
      .unwrap()
      .failed_builds
      .is_empty()
  );

  remove_all(&fixture.game, &fixture.record).unwrap();
  assert!(
    Record::load(&fixture.record)
      .unwrap()
      .failed_builds
      .is_empty()
  );
}

#[test]
fn never_overwrites_a_map_file_dmm_did_not_write() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  let foreign = fixture.overlay(None);
  pack(&foreign, MAP_FILES);
  let bytes = fs::read(&foreign).unwrap();

  assert_eq!(
    fixture.apply(None, std::slice::from_ref(&skin)),
    refused(SquadsOverlayRefusal::ForeignFile)
  );
  remove_all(&fixture.game, &fixture.record).unwrap();
  assert_eq!(fs::read(&foreign).unwrap(), bytes);
}

#[test]
fn removal_sweeps_build_folders_a_crash_left() {
  let fixture = fixture();
  let leftover = work_root(&fixture.record).join(format!("{WORK_PREFIX}crashed"));
  fs::create_dir_all(leftover.join("tree")).unwrap();
  fs::write(leftover.join("tree").join("big.vpk"), b"data").unwrap();
  let unrelated = work_root(&fixture.record).join("keep");
  fs::create_dir_all(&unrelated).unwrap();

  remove_all(&fixture.game, &fixture.record).unwrap();
  assert!(!leftover.exists());
  assert!(unrelated.exists());

  let skin = fixture.skin(None, "100", HERO);
  fixture.apply(None, &[skin]);
  let builds = fs::read_dir(work_root(&fixture.record))
    .unwrap()
    .filter(|entry| {
      entry
        .as_ref()
        .unwrap()
        .file_name()
        .to_string_lossy()
        .starts_with(WORK_PREFIX)
    })
    .count();
  assert_eq!(builds, 0);
}

#[test]
fn removal_goes_on_past_a_path_it_cannot_remove() {
  let fixture = fixture();
  let skin = fixture.skin(Some("profile_a"), "100", HERO);
  fixture.apply(Some("profile_a"), &[skin]);
  // Recorded as DMM's and sorted first, but a folder: removing it fails.
  let blocked = fixture.overlay(None);
  fs::create_dir_all(&blocked).unwrap();
  let mut record = Record::load(&fixture.record).unwrap();
  let built = BuiltOverlay {
    original_sha256: String::new(),
    fingerprint: String::new(),
    size: fs::metadata(&blocked).unwrap().len(),
  };
  record.overlays.insert(blocked.clone(), Some(built));
  record.save(&fixture.record).unwrap();

  assert!(remove_all(&fixture.game, &fixture.record).is_err());
  assert!(blocked.is_dir());
  assert!(!fixture.overlay(Some("profile_a")).exists());
  assert_eq!(
    Record::load(&fixture.record).unwrap().overlays[&fixture.overlay(Some("profile_a"))],
    None
  );
}

#[test]
fn a_pick_matching_several_vpks_in_the_mod_library_is_missing() {
  let fixture = fixture();
  let store = fixture.store().join("100");
  pack(&store.join("extracted").join("a").join("skin.vpk"), HERO);
  pack(&store.join("extracted").join("b").join("skin.vpk"), HERO);
  let skin = SquadsOverlaySkin {
    mod_id: "100".into(),
    vpk_names: vec!["skin.vpk".into()],
  };

  assert_eq!(
    fixture.apply(None, &[skin]),
    refused(SquadsOverlayRefusal::MissingSkin {
      mod_id: "100".into()
    })
  );
  assert!(!fixture.overlay(None).exists());
}

#[test]
fn refuses_a_skin_that_overlaps_a_map_file() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", &[("materials/map/floor.vmat_c", b"other")]);

  assert_eq!(
    fixture.apply(None, &[skin]),
    refused(SquadsOverlayRefusal::MapOverlap {
      path: "materials/map/floor.vmat_c".into()
    })
  );
  assert!(!fixture.overlay(None).exists());
}

#[test]
fn refuses_two_skins_shipping_the_same_file() {
  let fixture = fixture();
  let first = fixture.skin(None, "100", HERO);
  let second = fixture.skin(None, "200", &[("models/heroes/hero/hero.vmdl_c", b"other")]);

  assert_eq!(
    fixture.apply(None, &[first, second]),
    refused(SquadsOverlayRefusal::SkinCollision {
      path: "models/heroes/hero/hero.vmdl_c".into()
    })
  );
}

const MODEL: &str = "models/heroes/hero/hero.vmdl_c";

/// Variants of one skin, each shipping the hero's model, as a disabled mod
/// keeps them in the profile.
fn disabled_variants(fixture: &Fixture) -> SquadsOverlaySkin {
  let addons = fixture.addons(None);
  let variants: [(&str, &str, &[u8]); 3] = [
    (
      "700_variant_b.vpk",
      "materials/heroes/hero/b.vmat_c",
      b"b model",
    ),
    (
      "700_variant_a.vpk",
      "materials/heroes/hero/a.vmat_c",
      b"a model",
    ),
    (
      "700_variant_c.vpk",
      "materials/heroes/hero/c.vmat_c",
      b"c model",
    ),
  ];
  for (name, material, model) in variants {
    pack(
      &addons.join(name),
      &[(MODEL, model), (material, b"material")],
    );
  }
  let mut manifest = ProfileVpkManifest::load(&addons).unwrap();
  let disabled = variants.map(|(name, _, _)| name.to_string()).to_vec();
  manifest.mark_disabled("700", disabled, Vec::new());
  manifest.save(&addons).unwrap();
  SquadsOverlaySkin {
    mod_id: "700".into(),
    vpk_names: Vec::new(),
  }
}

#[test]
fn a_pick_takes_a_path_its_variants_share_from_the_first_one_install_mounts() {
  let fixture = fixture();
  let skin = disabled_variants(&fixture);

  assert_eq!(
    fixture.apply(None, std::slice::from_ref(&skin)),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(fixture.entry(None, MODEL), b"b model");
  for material in ["a", "b", "c"] {
    let path = format!("materials/heroes/hero/{material}.vmat_c");
    assert!(fixture.entries(None).contains(&path));
  }

  let picked = SquadsOverlaySkin {
    vpk_names: vec!["variant_c.vpk".into(), "variant_a.vpk".into()],
    ..skin
  };
  assert_eq!(
    fixture.apply(None, &[picked]),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(fixture.entry(None, MODEL), b"c model");
  assert!(
    !fixture
      .entries(None)
      .contains(&"materials/heroes/hero/b.vmat_c".to_string())
  );
}

#[test]
fn refuses_a_variant_pick_sharing_a_file_with_another_pick() {
  let fixture = fixture();
  let variants = disabled_variants(&fixture);
  let other = fixture.skin(None, "100", HERO);

  assert_eq!(
    fixture.apply(None, &[variants, other]),
    refused(SquadsOverlayRefusal::SkinCollision { path: MODEL.into() })
  );
}

#[test]
fn a_mounted_pick_takes_a_shared_path_from_its_lowest_pak() {
  let fixture = fixture();
  fixture.mount_paks(
    None,
    "800",
    &[
      ("pak07_dir.vpk", &[(MODEL, b"pak07 model")]),
      ("pak03_dir.vpk", &[(MODEL, b"pak03 model")]),
    ],
  );
  let skin = SquadsOverlaySkin {
    mod_id: "800".into(),
    vpk_names: Vec::new(),
  };

  assert_eq!(fixture.apply(None, &[skin]), SquadsOverlayOutcome::Applied);
  assert_eq!(fixture.entry(None, MODEL), b"pak03 model");
}

#[test]
fn refuses_a_skin_that_is_not_on_disk() {
  let fixture = fixture();
  let missing = SquadsOverlaySkin {
    mod_id: "300".into(),
    vpk_names: Vec::new(),
  };
  assert_eq!(
    fixture.apply(None, &[missing]),
    refused(SquadsOverlayRefusal::MissingSkin {
      mod_id: "300".into()
    })
  );

  let skin = fixture.skin(None, "100", HERO);
  let wrong_variant = SquadsOverlaySkin {
    vpk_names: vec!["other.vpk".into()],
    ..skin
  };
  assert_eq!(
    fixture.apply(None, &[wrong_variant]),
    refused(SquadsOverlayRefusal::MissingSkin {
      mod_id: "100".into()
    })
  );
}

#[test]
fn rejects_unsafe_mod_ids_and_vpk_names() {
  let fixture = fixture();
  let traversal = SquadsOverlaySkin {
    mod_id: "../100".into(),
    vpk_names: Vec::new(),
  };
  assert!(fixture.try_apply(None, &[traversal], &[]).is_err());
  let name = SquadsOverlaySkin {
    mod_id: "100".into(),
    vpk_names: vec!["../skin.vpk".into()],
  };
  assert!(fixture.try_apply(None, &[name], &[]).is_err());
  assert!(fixture.try_apply(None, &[], &["../500".into()]).is_err());
}

#[test]
fn writes_only_the_overlay_of_a_supported_profile() {
  let fixture = fixture();
  fixture.mount(Some("profile_a"), "500", LAUNCH_SKIN);
  let skin = fixture.skin(Some("profile_a"), "100", HERO);
  for profile in ["maps", "../x", "profile_a/b", "server_1", "profile_", ""] {
    assert_eq!(
      fixture.apply(Some(profile), std::slice::from_ref(&skin)),
      refused(SquadsOverlayRefusal::UnsupportedProfile),
      "{profile}"
    );
  }

  let before = fixture.files();
  assert_eq!(
    fixture.apply_hiding(Some("profile_a"), &[skin], &["500"]),
    SquadsOverlayOutcome::Applied
  );
  let after = fixture.files();
  let added: Vec<&PathBuf> = after
    .keys()
    .filter(|path| !before.contains_key(*path))
    .collect();
  assert_eq!(added, [&fixture.overlay(Some("profile_a"))]);
  assert!(
    before
      .iter()
      .all(|(path, bytes)| after.get(path) == Some(bytes))
  );
  assert!(
    fixture
      .overlay(Some("profile_a"))
      .ends_with("game/citadel/addons/profile_a/maps/start.vpk")
  );
}

#[test]
fn removes_only_recorded_overlay_files() {
  let fixture = fixture();
  let skin = fixture.skin(Some("profile_a"), "100", HERO);
  assert_eq!(
    fixture.apply(Some("profile_a"), &[skin]),
    SquadsOverlayOutcome::Applied
  );

  // Not written by DMM, and paths outside the overlay folders.
  let foreign = fixture.overlay(None);
  pack(&foreign, MAP_FILES);
  let original = original_map(&fixture.game, SquadsOverlayMap::Start);
  let mut record = Record::load(&fixture.record).unwrap();
  record.overlays.insert(original.clone(), None);
  record.overlays.insert(
    addons_dir(&fixture.game).join("maps").join("other.vpk"),
    None,
  );
  record.save(&fixture.record).unwrap();
  let other = addons_dir(&fixture.game).join("maps").join("other.vpk");
  fs::write(&other, b"other").unwrap();

  assert_eq!(
    remove_all(&fixture.game, &fixture.record).unwrap(),
    SquadsOverlayOutcome::Removed
  );
  assert!(!fixture.overlay(Some("profile_a")).exists());
  assert!(!addons_dir(&fixture.game).join("profile_a/maps").exists());
  assert!(foreign.exists() && other.exists() && original.exists());
  assert_eq!(
    remove_all(&fixture.game, &fixture.record).unwrap(),
    SquadsOverlayOutcome::Unchanged
  );
}

#[test]
fn an_overlay_restored_from_a_backup_is_swept_again() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  fixture.apply(None, &[skin]);
  let overlay = fixture.overlay(None);
  let bytes = fs::read(&overlay).unwrap();
  remove_all(&fixture.game, &fixture.record).unwrap();

  fs::create_dir_all(overlay.parent().unwrap()).unwrap();
  fs::write(&overlay, bytes).unwrap();
  assert_eq!(
    remove_all(&fixture.game, &fixture.record).unwrap(),
    SquadsOverlayOutcome::Removed
  );
}

#[test]
fn an_overlay_of_an_updated_map_is_removed() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  fixture.apply(None, std::slice::from_ref(&skin));
  let status = |fixture: &Fixture| status(&fixture.game, &fixture.record).unwrap();
  assert_eq!(
    status(&fixture),
    SquadsOverlayStatus {
      installed: true,
      stale: false,
      loaded_by_game: Vec::new()
    }
  );

  // The game update now ships one of the skin's files, so no rebuild is possible.
  pack(
    &original_map(&fixture.game, SquadsOverlayMap::Start),
    &[("models/heroes/hero/hero.vmdl_c", b"map model")],
  );
  assert!(status(&fixture).stale);
  assert_eq!(
    fixture.apply(None, &[skin]),
    refused(SquadsOverlayRefusal::MapOverlap {
      path: "models/heroes/hero/hero.vmdl_c".into()
    })
  );
  assert!(!fixture.overlay(None).exists());
  assert!(!status(&fixture).installed);
}

#[test]
fn switching_profile_removes_the_other_profiles_overlay() {
  let fixture = fixture();
  let a = fixture.skin(Some("profile_a"), "100", HERO);
  fixture.apply(Some("profile_a"), std::slice::from_ref(&a));
  fixture.apply_hideout(Some("profile_a"), &[a]);
  let b = fixture.skin(None, "100", HERO);

  assert_eq!(fixture.apply(None, &[b]), SquadsOverlayOutcome::Applied);
  assert!(!fixture.overlay(Some("profile_a")).exists());
  assert!(!fixture.hideout(Some("profile_a")).exists());
  assert!(fixture.overlay(None).exists());
}

#[test]
fn an_empty_skin_list_removes_the_overlay() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  fixture.apply(None, &[skin]);
  assert_eq!(fixture.apply(None, &[]), SquadsOverlayOutcome::Removed);
  assert!(!fixture.overlay(None).exists());
}

#[cfg(windows)]
#[test]
fn an_overlay_the_game_holds_open_is_deferred() {
  use std::os::windows::fs::OpenOptionsExt;

  let fixture = fixture();
  let first = fixture.skin(None, "100", HERO);
  fixture.apply(None, std::slice::from_ref(&first));
  let overlay = fixture.overlay(None);
  let bytes = fs::read(&overlay).unwrap();
  let second = fixture.skin(
    None,
    "200",
    &[("models/heroes/other/other.vmdl_c", b"other")],
  );

  let held = fs::OpenOptions::new()
    .read(true)
    .share_mode(0)
    .open(&overlay)
    .unwrap();
  assert_eq!(
    fixture.apply(None, &[first.clone(), second.clone()]),
    SquadsOverlayOutcome::Deferred
  );
  assert_eq!(
    remove_all(&fixture.game, &fixture.record).unwrap(),
    SquadsOverlayOutcome::Deferred
  );
  drop(held);
  assert_eq!(fs::read(&overlay).unwrap(), bytes);
  assert!(!overlay.with_file_name(TEMP_FILE).exists());

  assert_eq!(
    fixture.apply(None, &[first, second]),
    SquadsOverlayOutcome::Applied
  );
}

/// The game opens the file after the probe but before the rename.
#[cfg(windows)]
#[test]
fn install_reports_a_destination_opened_after_the_probe() {
  use std::os::windows::fs::OpenOptionsExt;

  let temp = tempfile::tempdir().unwrap();
  let destination = temp.path().join("maps").join("start.vpk");
  fs::create_dir_all(destination.parent().unwrap()).unwrap();
  fs::write(&destination, b"old").unwrap();
  let built = temp.path().join("built.vpk");
  fs::write(&built, b"new").unwrap();

  // A reader that shares reads, as a game streaming a map would.
  let held = fs::OpenOptions::new()
    .read(true)
    .share_mode(1)
    .open(&destination)
    .unwrap();
  assert!(!install(&built, &destination).unwrap());
  drop(held);
  assert_eq!(fs::read(&destination).unwrap(), b"old");
  assert!(!destination.with_file_name(TEMP_FILE).exists());
}

/// A rename succeeds over a reader that shares delete access, so install must
/// probe again rather than rely on the rename failing.
#[cfg(windows)]
#[test]
fn install_leaves_a_destination_held_with_shared_delete() {
  use std::os::windows::fs::OpenOptionsExt;
  const FILE_SHARE_READ: u32 = 1;
  const FILE_SHARE_DELETE: u32 = 4;

  let temp = tempfile::tempdir().unwrap();
  let destination = temp.path().join("maps").join("start.vpk");
  fs::create_dir_all(destination.parent().unwrap()).unwrap();
  fs::write(&destination, b"old").unwrap();
  let built = temp.path().join("built.vpk");
  fs::write(&built, b"new").unwrap();

  let held = fs::OpenOptions::new()
    .read(true)
    .share_mode(FILE_SHARE_READ | FILE_SHARE_DELETE)
    .open(&destination)
    .unwrap();
  assert!(!install(&built, &destination).unwrap());
  drop(held);
  assert_eq!(fs::read(&destination).unwrap(), b"old");
  assert!(!destination.with_file_name(TEMP_FILE).exists());
}

#[test]
fn finds_the_profile_the_game_mounted() {
  let paths = |list: &[&str]| list.iter().map(ToString::to_string).collect::<Vec<_>>();
  assert_eq!(mounted_profile(&paths(&["citadel/addons"])), Some(None));
  assert_eq!(
    mounted_profile(&paths(&[
      "citadel/addons/server_1",
      "citadel/addons/profile_a",
      "citadel/addons2/profile_a",
    ])),
    Some(Some("profile_a".into()))
  );
  assert_eq!(mounted_profile(&paths(&["citadel/addons/server_1"])), None);
  assert_eq!(mounted_profile(&paths(&["citadel/addons/maps"])), None);
  assert_eq!(
    mounted_profile(&paths(&["citadel/addons2/profile_a"])),
    None
  );
  assert_eq!(mounted_profile(&[]), None);
}

#[test]
fn hiding_the_launch_skin_backfills_only_the_paths_the_pick_lacks() {
  let fixture = fixture();
  fixture.mount(None, "500", LAUNCH_SKIN);
  let pick = fixture.skin(
    None,
    "100",
    &[("models/heroes/hero/hero.vmdl_c", b"picked model")],
  );
  assert_eq!(
    fixture.apply(None, std::slice::from_ref(&pick)),
    SquadsOverlayOutcome::Applied
  );

  assert_eq!(
    fixture.apply_hiding(None, &[pick], &["500"]),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(fixture.entries(None), HIDDEN_LAUNCH_SKIN);
  assert_eq!(
    fixture.entry(None, "models/heroes/hero/hero.vmdl_c"),
    b"picked model"
  );
  assert_eq!(
    fixture.entry(None, "materials/heroes/hero/skin.vmat_c"),
    b"vanilla material"
  );
  assert_eq!(
    fixture.entry(None, "sounds/hero/voice.vsnd_c"),
    b"vanilla voice"
  );
}

#[test]
fn a_launch_skin_shown_over_its_hidden_sibling_keeps_their_shared_paths() {
  let fixture = fixture();
  fixture.mount(None, "500", LAUNCH_SKIN);
  fixture.mount(
    None,
    "600",
    &[("models/heroes/hero/hero.vmdl_c", b"sibling model")],
  );
  let sibling = SquadsOverlaySkin {
    mod_id: "600".into(),
    vpk_names: Vec::new(),
  };

  assert_eq!(
    fixture.apply_hiding(None, &[sibling], &["500"]),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(
    fixture.entry(None, "models/heroes/hero/hero.vmdl_c"),
    b"sibling model"
  );
  assert_eq!(
    fixture.entry(None, "materials/heroes/hero/skin.vmat_c"),
    b"vanilla material"
  );
}

#[test]
fn the_default_skin_backfills_every_cosmetic_path_of_the_launch_skin() {
  let fixture = fixture();
  fixture.mount(None, "500", LAUNCH_SKIN);

  assert_eq!(
    fixture.apply_hiding(None, &[], &["500"]),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(fixture.entries(None), HIDDEN_LAUNCH_SKIN);
  assert_eq!(
    fixture.entry(None, "models/heroes/hero/hero.vmdl_c"),
    b"vanilla model"
  );
  assert_eq!(
    fixture.apply_hiding(None, &[], &["500"]),
    SquadsOverlayOutcome::Unchanged
  );
}

#[test]
fn hiding_a_launch_skin_of_several_paks_backfills_every_path_once() {
  let fixture = fixture();
  let (first, rest) = LAUNCH_SKIN.split_at(2);
  fixture.mount_paks(
    None,
    "500",
    &[
      ("pak01_dir.vpk", first),
      ("pak02_dir.vpk", rest),
      ("pak03_dir.vpk", &[(MODEL, b"variant model")]),
    ],
  );

  assert_eq!(
    fixture.apply_hiding(None, &[], &["500"]),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(fixture.entries(None), HIDDEN_LAUNCH_SKIN);
  assert_eq!(fixture.entry(None, MODEL), b"vanilla model");
}

#[test]
fn a_hidden_mod_the_game_did_not_mount_hides_nothing() {
  let fixture = fixture();
  fixture.skin(None, "500", LAUNCH_SKIN);
  let pick = fixture.skin(
    None,
    "100",
    &[("models/heroes/hero/hero.vmdl_c", b"picked model")],
  );

  assert_eq!(
    fixture.apply_hiding(None, &[pick], &["500"]),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(
    fixture.entries(None),
    [
      "maps/start/world.vwrld_c",
      "materials/map/floor.vmat_c",
      "models/heroes/hero/hero.vmdl_c",
    ]
  );
}

#[test]
fn a_base_game_update_rebuilds_a_hiding_overlay() {
  let fixture = fixture();
  fixture.mount(None, "500", LAUNCH_SKIN);
  fixture.apply_hiding(None, &[], &["500"]);

  pack(
    &vanilla_pak(&fixture.game),
    &[("models/heroes/hero/hero.vmdl_c", b"patched vanilla model")],
  );
  assert_eq!(
    fixture.apply_hiding(None, &[], &["500"]),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(
    fixture.entries(None),
    [
      "maps/start/world.vwrld_c",
      "materials/map/floor.vmat_c",
      "models/heroes/hero/hero.vmdl_c",
    ]
  );
  assert_eq!(
    fixture.entry(None, "models/heroes/hero/hero.vmdl_c"),
    b"patched vanilla model"
  );
}

#[test]
fn shows_skins_kept_only_in_the_mod_library() {
  let fixture = fixture();
  let store = fixture.store();
  pack(&store.join("100").join("files").join("skin.vpk"), HERO);
  let extracted = store.join("200").join("extracted").join("archive");
  pack(
    &extracted.join("variant_a.vpk"),
    &[("models/heroes/other/a.vmdl_c", b"a")],
  );
  pack(
    &extracted.join("variant_b.vpk"),
    &[("models/heroes/other/b.vmdl_c", b"b")],
  );
  let skins = [
    SquadsOverlaySkin {
      mod_id: "100".into(),
      vpk_names: Vec::new(),
    },
    SquadsOverlaySkin {
      mod_id: "200".into(),
      vpk_names: vec!["variant_b.vpk".into()],
    },
  ];

  assert_eq!(fixture.apply(None, &skins), SquadsOverlayOutcome::Applied);
  let entries = fixture.entries(None);
  assert!(entries.contains(&"models/heroes/hero/hero.vmdl_c".to_string()));
  assert!(entries.contains(&"models/heroes/other/b.vmdl_c".to_string()));
  assert!(!entries.contains(&"models/heroes/other/a.vmdl_c".to_string()));
}

#[test]
fn tells_where_each_skin_would_be_read_from() {
  let fixture = fixture();
  fixture.mount(None, "500", LAUNCH_SKIN);
  fixture.skin(None, "100", HERO);
  let store = fixture.store();
  pack(&store.join("300").join("files").join("skin.vpk"), HERO);
  fs::create_dir_all(store.join("400")).unwrap();
  fs::write(store.join("400").join("skin.zip"), b"archive").unwrap();
  let skin = |mod_id: &str| SquadsOverlaySkin {
    mod_id: mod_id.into(),
    vpk_names: Vec::new(),
  };

  let sources: Vec<SquadsSkinSource> = swappable_skins(
    &fixture.addons(None),
    &store,
    &["500", "100", "300", "400", "900"].map(skin),
  )
  .unwrap()
  .into_iter()
  .map(|found| found.source)
  .collect();
  assert_eq!(
    sources,
    [
      SquadsSkinSource::Mounted,
      SquadsSkinSource::Profile,
      SquadsSkinSource::Library,
      SquadsSkinSource::Unavailable,
      SquadsSkinSource::Unavailable,
    ]
  );
  assert!(swappable_skins(&fixture.addons(None), &store, &[skin("../500")]).is_err());
}

#[test]
fn both_maps_get_an_overlay_and_a_removal_takes_both() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);

  assert_eq!(
    fixture.apply_hideout(None, std::slice::from_ref(&skin)),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(fixture.apply(None, &[skin]), SquadsOverlayOutcome::Applied);
  for (overlay, files) in [
    (fixture.overlay(None), MAP_FILES),
    (fixture.hideout(None), HIDEOUT_FILES),
  ] {
    let overlay = VpkArchive::open(&overlay).unwrap();
    for (path, bytes) in files {
      assert_eq!(overlay.extract_entry(path).unwrap(), *bytes);
    }
    assert_eq!(overlay.extract_entry(MODEL).unwrap(), b"model");
  }
  assert_eq!(
    status(&fixture.game, &fixture.record).unwrap(),
    SquadsOverlayStatus {
      installed: true,
      stale: false,
      loaded_by_game: Vec::new()
    }
  );

  assert_eq!(
    remove_all(&fixture.game, &fixture.record).unwrap(),
    SquadsOverlayOutcome::Removed
  );
  assert!(!fixture.overlay(None).exists());
  assert!(!fixture.hideout(None).exists());
  assert!(!addons_dir(&fixture.game).join(OVERLAY_DIR).exists());
}

#[test]
fn an_update_of_one_map_leaves_the_other_maps_overlay() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  fixture.apply_hideout(None, std::slice::from_ref(&skin));
  fixture.apply(None, std::slice::from_ref(&skin));

  pack(
    &original_map(&fixture.game, SquadsOverlayMap::Start),
    &[("maps/start/world.vwrld_c", b"updated world")],
  );
  assert!(status(&fixture.game, &fixture.record).unwrap().stale);
  assert_eq!(fixture.apply(None, &[skin]), SquadsOverlayOutcome::Applied);
  assert!(fixture.hideout(None).exists());
  assert!(!status(&fixture.game, &fixture.record).unwrap().stale);
}

/// In the hideout the game holds its file: the build waits beside the record
/// and goes in once the file is free, during the next match.
#[cfg(windows)]
#[test]
fn a_hideout_held_by_the_game_is_installed_once_free_without_a_rebuild() {
  use std::os::windows::fs::OpenOptionsExt;
  const FILE_SHARE_READ: u32 = 1;

  let fixture = fixture();
  let first = fixture.skin(None, "100", HERO);
  assert_eq!(
    fixture.apply_hideout(None, std::slice::from_ref(&first)),
    SquadsOverlayOutcome::Applied
  );
  let hideout = fixture.hideout(None);
  let bytes = fs::read(&hideout).unwrap();
  let second = fixture.skin(
    None,
    "200",
    &[("models/heroes/other/other.vmdl_c", b"other")],
  );
  let skins = [first, second];

  let held = fs::OpenOptions::new()
    .read(true)
    .share_mode(FILE_SHARE_READ)
    .open(&hideout)
    .unwrap();
  assert_eq!(
    fixture.apply_hideout(None, &skins),
    SquadsOverlayOutcome::Deferred
  );
  let pending = pending_path(&fixture.record, SquadsOverlayMap::DlHideout);
  let built_at = fs::metadata(&pending).unwrap().modified().unwrap();
  assert_eq!(
    fixture.apply_hideout(None, &skins),
    SquadsOverlayOutcome::Deferred
  );
  assert_eq!(
    fs::metadata(&pending).unwrap().modified().unwrap(),
    built_at
  );
  drop(held);
  assert_eq!(fs::read(&hideout).unwrap(), bytes);
  assert!(!hideout.with_file_name(TEMP_FILE).exists());

  assert_eq!(
    fixture.apply_hideout(None, &skins),
    SquadsOverlayOutcome::Applied
  );
  assert!(!pending.exists());
  assert!(Record::load(&fixture.record).unwrap().pending.is_empty());
  let overlay = VpkArchive::open(&hideout).unwrap();
  assert_eq!(
    overlay
      .extract_entry("models/heroes/other/other.vmdl_c")
      .unwrap(),
    b"other"
  );
  for (path, bytes) in HIDEOUT_FILES {
    assert_eq!(overlay.extract_entry(path).unwrap(), *bytes);
  }
}

#[cfg(windows)]
#[test]
fn a_removal_drops_a_build_waiting_for_the_hideout() {
  use std::os::windows::fs::OpenOptionsExt;

  let fixture = fixture();
  let first = fixture.skin(None, "100", HERO);
  fixture.apply_hideout(None, std::slice::from_ref(&first));
  let second = fixture.skin(
    None,
    "200",
    &[("models/heroes/other/other.vmdl_c", b"other")],
  );
  let held = fs::OpenOptions::new()
    .read(true)
    .share_mode(1)
    .open(fixture.hideout(None))
    .unwrap();
  assert_eq!(
    fixture.apply_hideout(None, &[first, second]),
    SquadsOverlayOutcome::Deferred
  );
  let pending = pending_path(&fixture.record, SquadsOverlayMap::DlHideout);
  assert!(pending.is_file());

  assert_eq!(
    remove_all(&fixture.game, &fixture.record).unwrap(),
    SquadsOverlayOutcome::Deferred
  );
  assert!(!pending.exists());
  drop(held);
  assert_eq!(
    remove_all(&fixture.game, &fixture.record).unwrap(),
    SquadsOverlayOutcome::Removed
  );
  assert!(!fixture.hideout(None).exists());
}

/// The game reads its maps with others allowed to read too; a build reads the
/// original in place and must not need more.
#[cfg(windows)]
#[test]
fn builds_from_an_original_map_the_game_holds_open() {
  use std::os::windows::fs::OpenOptionsExt;

  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  let held = fs::OpenOptions::new()
    .read(true)
    .share_mode(1)
    .open(original_map(&fixture.game, SquadsOverlayMap::DlHideout))
    .unwrap();

  assert_eq!(
    fixture.apply_hideout(None, &[skin]),
    SquadsOverlayOutcome::Applied
  );
  drop(held);
}

#[test]
fn the_original_maps_hash_is_reused_while_its_size_and_time_match() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  fixture.apply_hideout(None, &[skin]);
  let original = original_map(&fixture.game, SquadsOverlayMap::DlHideout);
  let mut record = Record::load(&fixture.record).unwrap();
  let hash = record.skin_hashes.get_mut(&original).unwrap();
  let real = std::mem::replace(&mut hash.sha256, "cached".into());

  assert_eq!(record.file_sha256(&original).unwrap(), "cached");
  fs::OpenOptions::new()
    .write(true)
    .open(&original)
    .unwrap()
    .set_modified(SystemTime::now() + std::time::Duration::from_secs(60))
    .unwrap();
  assert_eq!(record.file_sha256(&original).unwrap(), real);
}

/// The cap counts what a skin adds, so a map far larger than it still builds.
#[test]
fn the_size_cap_counts_only_what_skins_add_to_the_map() {
  let temp = tempfile::tempdir().unwrap();
  let map = temp.path().join("map.vpk");
  let large = vec![7u8; 4096];
  pack(&map, &[("maps/big/world.vwrld_c", &large)]);
  let skin = temp.path().join("skin.vpk");
  pack(&skin, &[(MODEL, &[1u8; 1000])]);
  let skins = [vec![skin]];
  let build = |cap: u64, name: &str| {
    build::build_overlay(
      &map,
      (&skins, &[]),
      Path::new(""),
      &temp.path().join(name),
      cap,
      0,
    )
  };

  assert!(matches!(
    build(999, "small"),
    Err(build::BuildError::Refused(SquadsOverlayRefusal::TooLarge))
  ));
  assert!(build(1000, "fits").is_ok());
}

/// A game update of the hideout's map makes its overlay stale; the next apply
/// of either map takes it out, and the hideout's own apply builds it again.
#[test]
fn an_updated_hideout_map_removes_its_overlay() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  fixture.apply_hideout(None, std::slice::from_ref(&skin));
  fixture.apply(None, std::slice::from_ref(&skin));

  pack(
    &original_map(&fixture.game, SquadsOverlayMap::DlHideout),
    &[("maps/dl_hideout/world.vwrld_c", b"updated hideout")],
  );
  assert!(status(&fixture.game, &fixture.record).unwrap().stale);
  assert_eq!(
    fixture.apply(None, std::slice::from_ref(&skin)),
    SquadsOverlayOutcome::Unchanged
  );
  assert!(!fixture.hideout(None).exists());

  assert_eq!(
    fixture.apply_hideout(None, &[skin]),
    SquadsOverlayOutcome::Applied
  );
  let overlay = VpkArchive::open(&fixture.hideout(None)).unwrap();
  assert_eq!(
    overlay
      .extract_entry("maps/dl_hideout/world.vwrld_c")
      .unwrap(),
    b"updated hideout"
  );
  assert!(!status(&fixture.game, &fixture.record).unwrap().stale);
}

/// The game may hold an original map without sharing it: a later cycle retries,
/// and nothing is remembered as failed.
#[cfg(windows)]
#[test]
fn an_original_map_the_game_will_not_share_defers_the_build() {
  use std::os::windows::fs::OpenOptionsExt;

  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  let held = fs::OpenOptions::new()
    .read(true)
    .share_mode(0)
    .open(original_map(&fixture.game, SquadsOverlayMap::DlHideout))
    .unwrap();
  assert_eq!(
    fixture.apply_hideout(None, std::slice::from_ref(&skin)),
    SquadsOverlayOutcome::Deferred
  );
  assert!(
    Record::load(&fixture.record)
      .unwrap()
      .failed_builds
      .is_empty()
  );
  drop(held);
  assert_eq!(
    fixture.apply_hideout(None, &[skin]),
    SquadsOverlayOutcome::Applied
  );
}

#[test]
fn overlay_paths_are_start_and_hideout_only() {
  let fixture = fixture();
  let maps = addons_dir(&fixture.game).join("profile_a").join("maps");
  assert!(is_overlay_path(&fixture.game, &maps.join("start.vpk")));
  assert!(is_overlay_path(&fixture.game, &maps.join("dl_hideout.vpk")));
  assert!(is_overlay_path(
    &fixture.game,
    &addons_dir(&fixture.game)
      .join("maps")
      .join("dl_hideout.vpk")
  ));
  assert!(!is_overlay_path(
    &fixture.game,
    &maps.join("dl_midtown.vpk")
  ));
  assert!(!is_overlay_path(
    &fixture.game,
    &original_map(&fixture.game, SquadsOverlayMap::DlHideout)
  ));
}

/// A held overlay was loaded by the game; one rewritten since, or not held, was not.
#[cfg(windows)]
#[test]
fn status_names_the_overlays_the_game_holds() {
  use std::os::windows::fs::OpenOptionsExt;

  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  fixture.apply(None, std::slice::from_ref(&skin));
  fixture.apply_hideout(None, &[skin]);
  let loaded = |fixture: &Fixture| {
    status(&fixture.game, &fixture.record)
      .unwrap()
      .loaded_by_game
  };
  assert!(loaded(&fixture).is_empty());

  let held = fs::OpenOptions::new()
    .read(true)
    .share_mode(0)
    .open(fixture.overlay(None))
    .unwrap();
  assert_eq!(loaded(&fixture), vec![SquadsOverlayMap::Start]);
  drop(held);

  // A file that is not the one last written is not the pick's overlay.
  let overlay = fixture.overlay(None);
  let mut bytes = fs::read(&overlay).unwrap();
  bytes.push(0);
  fs::write(&overlay, bytes).unwrap();
  let _held = fs::OpenOptions::new()
    .read(true)
    .share_mode(0)
    .open(&overlay)
    .unwrap();
  assert!(loaded(&fixture).is_empty());
}

/// One volume for everything, with `available` bytes free.
fn one_volume(available: u64) -> impl Fn(&Path) -> Option<space::Volume> {
  move |_| {
    Some(space::Volume {
      mount: PathBuf::from("/"),
      available,
    })
  }
}

/// A short volume refuses the build before anything is written, and is
/// checked again on the next attempt rather than remembered.
#[test]
fn a_volume_short_of_space_refuses_the_build_until_space_frees() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  let attempt = |available: u64| {
    apply(
      &fixture.game,
      &fixture.record,
      &fixture.store(),
      None,
      SquadsOverlayMap::DlHideout,
      Wanted {
        skins: std::slice::from_ref(&skin),
        hidden: &[],
      },
      &one_volume(available),
    )
    .unwrap()
  };
  let original = fs::metadata(original_map(&fixture.game, SquadsOverlayMap::DlHideout))
    .unwrap()
    .len();
  let skin_size = fs::metadata(fixture.addons(None).join("100_skin.vpk"))
    .unwrap()
    .len();
  // Unpacked tree and archive in the work folder, plus the install's copy.
  let needed = 3 * (original + skin_size);

  assert_eq!(
    attempt(needed - 1),
    refused(SquadsOverlayRefusal::LowDiskSpace {
      needed,
      available: needed - 1
    })
  );
  assert!(!fixture.hideout(None).exists());
  assert!(!pending_path(&fixture.record, SquadsOverlayMap::DlHideout).exists());
  assert!(
    Record::load(&fixture.record)
      .unwrap()
      .failed_builds
      .is_empty()
  );
  assert_eq!(attempt(needed), SquadsOverlayOutcome::Applied);
}

/// A build that went in while its destination was held needs room for the
/// install's copy once the destination is free.
#[cfg(windows)]
#[test]
fn a_built_overlay_waits_for_space_to_install() {
  use std::os::windows::fs::OpenOptionsExt;

  let fixture = fixture();
  let first = fixture.skin(None, "100", HERO);
  fixture.apply_hideout(None, std::slice::from_ref(&first));
  let second = fixture.skin(
    None,
    "200",
    &[("models/heroes/other/other.vmdl_c", b"other")],
  );
  let skins = [first, second];
  let held = fs::OpenOptions::new()
    .read(true)
    .share_mode(1)
    .open(fixture.hideout(None))
    .unwrap();
  assert_eq!(
    fixture.apply_hideout(None, &skins),
    SquadsOverlayOutcome::Deferred
  );
  drop(held);
  let before = fs::read(fixture.hideout(None)).unwrap();
  let attempt = apply(
    &fixture.game,
    &fixture.record,
    &fixture.store(),
    None,
    SquadsOverlayMap::DlHideout,
    Wanted {
      skins: &skins,
      hidden: &[],
    },
    &one_volume(1),
  )
  .unwrap();
  assert!(matches!(
    attempt,
    SquadsOverlayOutcome::Refused {
      reason: SquadsOverlayRefusal::LowDiskSpace { available: 1, .. }
    }
  ));
  assert_eq!(fs::read(fixture.hideout(None)).unwrap(), before);
  assert!(pending_path(&fixture.record, SquadsOverlayMap::DlHideout).is_file());
  assert_eq!(
    fixture.apply_hideout(None, &skins),
    SquadsOverlayOutcome::Applied
  );
}

/// Restart Manager sees a reader that shares everything, which an exclusive
/// open probe would have had to block.
#[cfg(windows)]
#[test]
fn a_destination_read_with_full_sharing_is_held() {
  use std::os::windows::fs::OpenOptionsExt;
  const SHARE_ALL: u32 = 1 | 2 | 4;

  let fixture = fixture();
  let first = fixture.skin(None, "100", HERO);
  fixture.apply(None, std::slice::from_ref(&first));
  let second = fixture.skin(
    None,
    "200",
    &[("models/heroes/other/other.vmdl_c", b"other")],
  );
  let held = fs::OpenOptions::new()
    .read(true)
    .share_mode(SHARE_ALL)
    .open(fixture.overlay(None))
    .unwrap();
  assert_eq!(
    fixture.apply(None, &[first, second]),
    SquadsOverlayOutcome::Deferred
  );
  assert_eq!(
    status(&fixture.game, &fixture.record)
      .unwrap()
      .loaded_by_game,
    vec![SquadsOverlayMap::Start]
  );
  drop(held);
}

const PORTRAIT: &str = "panorama/images/heroes/";
const SQUADS: &str = "panorama/images/squads/";

fn portrait(image: &str, kind: &str) -> String {
  format!("{PORTRAIT}{image}_{kind}_psd.vtex_c")
}

/// The overlay's entries under `panorama/images/squads/`.
fn squads_entries(overlay: &Path) -> Vec<String> {
  let mut entries: Vec<String> = VpkArchive::open(overlay)
    .unwrap()
    .list_entries()
    .into_iter()
    .filter(|entry| entry.starts_with(SQUADS))
    .collect();
  entries.sort();
  entries
}

fn squads(generation: u8, names: &[&str]) -> Vec<String> {
  let mut paths: Vec<String> = names
    .iter()
    .map(|name| format!("{SQUADS}g{generation}/{name}_psd.vtex_c"))
    .collect();
  paths.sort();
  paths
}

#[test]
fn portraits_are_copied_under_each_hero_id() {
  let fixture = fixture();
  let (bull, gloat, mm, kali, critical) = (
    portrait("bull", "vertical"),
    portrait("bull", "card_gloat"),
    portrait("bull", "mm"),
    portrait("kali", "vertical"),
    portrait("kali", "card_critical"),
  );
  // Not a game image: atlas's is bull's, so this must not replace it.
  let stray = portrait("atlas", "vertical");
  let skin = fixture.skin(
    None,
    "100",
    &[
      (&bull, b"bull"),
      (&gloat, b"bull gloat"),
      (&mm, b"bull mm"),
      (&kali, b"kali"),
      (&critical, b"kali critical"),
      (&stray, b"stray"),
    ],
  );
  assert_eq!(fixture.apply(None, &[skin]), SquadsOverlayOutcome::Applied);

  let overlay = fixture.overlay(None);
  assert_eq!(
    squads_entries(&overlay),
    squads(
      1,
      &[
        "atlas_vertical",
        "atlas_card_gloat",
        "atlas_mm",
        "kali_vertical",
        "kali_card_critical",
        "viper_vertical",
        "viper_card_critical",
        "marker",
      ]
    )
  );
  let read = |name: &str| fixture.entry(None, &format!("{SQUADS}g1/{name}_psd.vtex_c"));
  assert_eq!(read("atlas_vertical"), b"bull");
  assert_eq!(read("atlas_card_gloat"), b"bull gloat");
  assert_eq!(read("atlas_mm"), b"bull mm");
  assert_eq!(read("viper_vertical"), b"kali");
  assert_eq!(read("viper_card_critical"), b"kali critical");
  assert!([&b"bull"[..], b"bull gloat", b"kali", b"kali critical"].contains(&&read("marker")[..]));
}

/// A pick's vertical alone: the HUD falls back to it, so no other portrait of
/// that hero is taken from the base game even when a hidden pak backfills it.
#[test]
fn a_hero_takes_every_portrait_from_one_source() {
  let fixture = fixture();
  let gloat = portrait("haze", "card_gloat");
  let mut vanilla = VANILLA.to_vec();
  vanilla.push((&gloat, b"vanilla gloat"));
  pack(&vanilla_pak(&fixture.game), &vanilla);
  fixture.mount(None, "500", &[(&gloat, b"launch gloat")]);
  let vertical = portrait("haze", "vertical");
  let skin = fixture.skin(None, "100", &[(&vertical, b"haze")]);

  assert_eq!(
    fixture.apply_hiding(None, &[skin], &["500"]),
    SquadsOverlayOutcome::Applied
  );
  let overlay = fixture.overlay(None);
  assert_eq!(
    squads_entries(&overlay),
    squads(1, &["haze_vertical", "marker"])
  );
  assert_eq!(fixture.entry(None, &gloat), b"vanilla gloat");
  assert_eq!(
    fixture.entry(None, &format!("{SQUADS}g1/marker_psd.vtex_c")),
    b"haze"
  );
}

#[test]
fn a_hidden_skin_gets_the_base_game_portraits() {
  let fixture = fixture();
  let (vertical, gloat) = (
    portrait("yamato", "vertical"),
    portrait("yamato", "card_gloat"),
  );
  let mut vanilla = VANILLA.to_vec();
  vanilla.push((&vertical, b"vanilla yamato"));
  vanilla.push((&gloat, b"vanilla gloat"));
  pack(&vanilla_pak(&fixture.game), &vanilla);
  fixture.mount(
    None,
    "500",
    &[(&vertical, b"launch yamato"), (&gloat, b"launch gloat")],
  );

  assert_eq!(
    fixture.apply_hiding(None, &[], &["500"]),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(
    squads_entries(&fixture.overlay(None)),
    squads(1, &["yamato_vertical", "yamato_card_gloat", "marker"])
  );
  let read = |name: &str| fixture.entry(None, &format!("{SQUADS}g1/{name}_psd.vtex_c"));
  assert_eq!(read("yamato_vertical"), b"vanilla yamato");
  assert_eq!(read("yamato_card_gloat"), b"vanilla gloat");
}

#[test]
fn no_portrait_writes_no_squads_folder() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  assert_eq!(fixture.apply(None, &[skin]), SquadsOverlayOutcome::Applied);
  assert!(squads_entries(&fixture.overlay(None)).is_empty());
}

/// Both maps use one generation, kept across rebuilds of the same picks and
/// moved on by a new pick.
#[test]
fn the_portrait_generation_changes_only_with_the_picks() {
  let fixture = fixture();
  let vertical = portrait("haze", "vertical");
  let first = fixture.skin(None, "100", &[(&vertical, b"first")]);
  let generation = || Record::load(&fixture.record).unwrap().generation;

  assert_eq!(
    fixture.apply(None, std::slice::from_ref(&first)),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(generation(), 1);
  assert_eq!(
    fixture.apply(None, std::slice::from_ref(&first)),
    SquadsOverlayOutcome::Unchanged
  );
  fs::remove_file(fixture.overlay(None)).unwrap();
  assert_eq!(
    fixture.apply(None, std::slice::from_ref(&first)),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(
    squads_entries(&fixture.overlay(None)),
    squads(1, &["haze_vertical", "marker"])
  );

  let second = fixture.skin(None, "200", &[(&vertical, b"second")]);
  assert_eq!(
    fixture.apply(None, std::slice::from_ref(&second)),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(
    fixture.apply_hideout(None, std::slice::from_ref(&second)),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(
    fixture.apply(None, std::slice::from_ref(&second)),
    SquadsOverlayOutcome::Unchanged
  );
  assert_eq!(generation(), 2);
  let expected = squads(2, &["haze_vertical", "marker"]);
  assert_eq!(squads_entries(&fixture.overlay(None)), expected);
  assert_eq!(squads_entries(&fixture.hideout(None)), expected);
  assert_eq!(
    fixture.entry(None, &format!("{SQUADS}g2/haze_vertical_psd.vtex_c")),
    b"second"
  );
}

#[test]
fn the_portrait_generation_wraps_after_63() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", &[(&portrait("haze", "vertical")[..], b"haze")]);
  let mut record = Record {
    generation: 63,
    ..Record::default()
  };
  record.save(&fixture.record).unwrap();
  assert_eq!(fixture.apply(None, &[skin]), SquadsOverlayOutcome::Applied);
  record = Record::load(&fixture.record).unwrap();
  assert_eq!(record.generation, 0);
  assert_eq!(
    squads_entries(&fixture.overlay(None)),
    squads(0, &["haze_vertical", "marker"])
  );
}

/// A record written before generations existed still loads.
#[test]
fn a_record_without_a_generation_loads() {
  let fixture = fixture();
  fs::create_dir_all(fixture.record.parent().unwrap()).unwrap();
  fs::write(&fixture.record, br#"{"overlays":{},"skinHashes":{}}"#).unwrap();
  let record = Record::load(&fixture.record).unwrap();
  assert_eq!(
    (record.generation, record.generation_content.as_str()),
    (0, "")
  );
}

#[test]
fn nothing_under_maps_ui_is_an_overlay_path() {
  let fixture = fixture();
  let ui = |profile: Option<&str>| fixture.addons(profile).join("maps").join("ui");
  for path in [
    ui(Some("profile_a")).join("hero_prefabs").join("hero.vpk"),
    ui(None).join("hero_postgame_portrait").join("hero.vpk"),
    ui(None).join("other").join("hero.vpk"),
    ui(None).join("hero_prefabs").join("hero.txt"),
    ui(None).join("hero_prefabs").join("sub").join("hero.vpk"),
    ui(None).join("hero_prefabs").join("..").join("hero.vpk"),
    ui(Some("not_a_profile"))
      .join("hero_prefabs")
      .join("hero.vpk"),
    fixture
      .game
      .join("game/citadel/maps/ui/hero_prefabs/hero.vpk"),
  ] {
    assert!(!is_overlay_path(&fixture.game, &path), "{}", path.display());
  }
}

#[test]
fn a_file_put_over_a_recorded_overlay_is_left_and_never_overwritten() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  fixture.apply(None, std::slice::from_ref(&skin));
  let overlay = fixture.overlay(None);
  pack(&overlay, MAP_FILES);
  let foreign = fs::read(&overlay).unwrap();

  assert_eq!(
    fixture.apply(None, std::slice::from_ref(&skin)),
    refused(SquadsOverlayRefusal::ForeignFile)
  );
  remove_all(&fixture.game, &fixture.record).unwrap();
  assert_eq!(fs::read(&overlay).unwrap(), foreign);
}

#[test]
fn an_overlay_from_before_the_marker_is_still_removed() {
  let fixture = fixture();
  let overlay = fixture.overlay(None);
  fs::create_dir_all(overlay.parent().unwrap()).unwrap();
  fs::write(&overlay, b"unmarked").unwrap();
  // As BUILD_VERSION 8 wrote it: no marker.
  let record = serde_json::json!({
    "overlays": {
      overlay.to_str().unwrap(): {
        "originalSha256": "",
        "fingerprint": "",
        "size": 8
      }
    },
    "skinHashes": {},
    "failedBuilds": {},
    "pending": {},
    "generation": 3,
    "generationContent": ""
  });
  fs::create_dir_all(fixture.record.parent().unwrap()).unwrap();
  fs::write(&fixture.record, record.to_string()).unwrap();

  assert_eq!(
    remove_all(&fixture.game, &fixture.record).unwrap(),
    SquadsOverlayOutcome::Removed
  );
  assert!(!overlay.exists());
}

#[test]
fn an_unreadable_record_is_set_aside_and_marked_overlays_still_removed() {
  let fixture = fixture();
  let skin = fixture.skin(Some("profile_a"), "100", HERO);
  fixture.apply(Some("profile_a"), &[skin]);
  fs::write(&fixture.record, b"{ not json").unwrap();
  let foreign = fixture.overlay(None);
  pack(&foreign, MAP_FILES);

  assert_eq!(
    remove_all(&fixture.game, &fixture.record).unwrap(),
    SquadsOverlayOutcome::Removed
  );
  assert!(!fixture.overlay(Some("profile_a")).exists());
  assert!(foreign.exists());
  let mut corrupt = fixture.record.clone().into_os_string();
  corrupt.push(".corrupt");
  assert_eq!(fs::read(corrupt).unwrap(), b"{ not json");
}

#[test]
fn a_launch_while_the_game_runs_keeps_its_overlays() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  fixture.apply(None, &[skin]);

  sweep_before_launch(&fixture.game, &fixture.record, true);
  assert!(fixture.overlay(None).exists());
  sweep_before_launch(&fixture.game, &fixture.record, false);
  assert!(!fixture.overlay(None).exists());
}

#[test]
fn a_launch_goes_on_past_an_unreadable_record() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  fixture.apply(None, &[skin]);
  fs::write(&fixture.record, b"{ not json").unwrap();

  sweep_before_launch(&fixture.game, &fixture.record, false);
  assert!(!fixture.overlay(None).exists());
}

#[test]
fn install_replaces_a_temp_file_left_behind() {
  let temp = tempfile::tempdir().unwrap();
  let built = temp.path().join("built.vpk");
  fs::write(&built, b"overlay").unwrap();
  let destination = temp.path().join("maps").join("start.vpk");
  fs::create_dir_all(destination.parent().unwrap()).unwrap();
  fs::write(destination.with_file_name(TEMP_FILE), b"stale").unwrap();

  assert!(install(&built, &destination).unwrap());
  assert_eq!(fs::read(&destination).unwrap(), b"overlay");
  assert!(!destination.with_file_name(TEMP_FILE).exists());
}

#[test]
fn removal_sweeps_work_files_a_crash_left() {
  let fixture = fixture();
  let stray = work_root(&fixture.record).join(format!("{WORK_PREFIX}build.tmp"));
  fs::create_dir_all(stray.parent().unwrap()).unwrap();
  fs::write(&stray, b"build").unwrap();

  remove_all(&fixture.game, &fixture.record).unwrap();
  assert!(!stray.exists());
}

#[test]
fn only_io_failures_that_may_pass_are_transient() {
  let io = |kind| Error::Io(std::io::Error::from(kind));
  assert!(is_transient(&io(ErrorKind::StorageFull)));
  assert!(is_transient(&io(ErrorKind::PermissionDenied)));
  assert!(!is_transient(&io(ErrorKind::UnexpectedEof)));
  assert!(!is_transient(&Error::InvalidInput("bad VPK".into())));
}

#[cfg(windows)]
#[test]
fn a_build_failing_on_a_locked_skin_is_not_remembered() {
  use std::os::windows::fs::OpenOptionsExt;

  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  // Hashes the skin, so the hideout build below reads it from the cache.
  fixture.apply(None, std::slice::from_ref(&skin));
  let locked = fs::OpenOptions::new()
    .read(true)
    .share_mode(0)
    .open(fixture.addons(None).join("100_skin.vpk"))
    .unwrap();

  let hideout = || {
    apply(
      &fixture.game,
      &fixture.record,
      &fixture.store(),
      None,
      SquadsOverlayMap::DlHideout,
      Wanted {
        skins: std::slice::from_ref(&skin),
        hidden: &[],
      },
      &space::disk_volume,
    )
  };
  assert!(hideout().is_err());
  assert!(
    !Record::load(&fixture.record)
      .unwrap()
      .failed_builds
      .contains_key("dl_hideout.vpk")
  );
  drop(locked);
  assert_eq!(hideout().unwrap(), SquadsOverlayOutcome::Applied);
}

#[cfg(windows)]
#[test]
fn an_overlay_the_game_holds_without_sharing_stays_unchanged() {
  use std::os::windows::fs::OpenOptionsExt;

  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  fixture.apply(None, std::slice::from_ref(&skin));
  let held = fs::OpenOptions::new()
    .read(true)
    .share_mode(0)
    .open(fixture.overlay(None))
    .unwrap();
  assert_eq!(
    fixture.apply(None, &[skin]),
    SquadsOverlayOutcome::Unchanged
  );
  drop(held);
}

#[test]
fn a_lasting_removal_failure_is_logged_once_per_interval() {
  let start = std::time::Instant::now();
  assert!(failure_log_due(None, start));
  assert!(!failure_log_due(
    Some(start),
    start + std::time::Duration::from_secs(1)
  ));
  assert!(failure_log_due(Some(start), start + FAILURE_LOG_EVERY));
}
