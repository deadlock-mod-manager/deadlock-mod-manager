use super::*;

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

/// The cap counts what a skin adds, so a map far larger than it still builds.
/// A card has no copy under `squads/`, so only the option adds its bytes.
#[test]
fn the_size_cap_counts_only_what_skins_add_to_the_map() {
  let temp = tempfile::tempdir().unwrap();
  let map = temp.path().join("map.vpk");
  let large = vec![7u8; 4096];
  pack(&map, &[("maps/big/world.vwrld_c", &large)]);
  let skin = temp.path().join("skin.vpk");
  pack(
    &skin,
    &[
      (MODEL, &[1u8; 1000]),
      (&portrait("haze", "card")[..], &[1u8; 500]),
    ],
  );
  let resolved = Resolved {
    shown: vec![vec![skin]],
    hidden: Vec::new(),
  };
  let build = |cap: u64, native_cards: bool, name: &str| {
    build::build_overlay(
      &map,
      &resolved,
      Path::new(""),
      &temp.path().join(name),
      cap,
      0,
      native_cards,
    )
  };

  assert!(matches!(
    build(999, false, "small"),
    Err(build::BuildError::Refused(SquadsOverlayRefusal::TooLarge))
  ));
  assert!(build(1000, false, "fits").is_ok());
  assert!(matches!(
    build(1499, true, "cards small"),
    Err(build::BuildError::Refused(SquadsOverlayRefusal::TooLarge))
  ));
  assert!(build(1500, true, "cards fit").is_ok());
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

/// The overlay's portraits at the paths the game itself loads.
fn native_portraits(overlay: &Path) -> Vec<String> {
  let mut entries: Vec<String> = VpkArchive::open(overlay)
    .unwrap()
    .list_entries()
    .into_iter()
    .filter(|entry| {
      entry
        .strip_prefix(PORTRAIT)
        .is_some_and(|name| !name.contains('/') && name.ends_with("_psd.vtex_c"))
    })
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

#[test]
fn native_portraits_are_left_out_but_other_hero_images_ship() {
  let fixture = fixture();
  let (card, background) = (
    portrait("haze", "card"),
    format!("{PORTRAIT}backgrounds/haze_bg_psd.vtex_c"),
  );
  let skin = fixture.skin(
    None,
    "100",
    &[
      (&portrait("haze", "vertical"), b"haze"),
      (&card, b"haze card"),
      (&background, b"haze bg"),
    ],
  );
  assert_eq!(fixture.apply(None, &[skin]), SquadsOverlayOutcome::Applied);

  let overlay = fixture.overlay(None);
  assert!(native_portraits(&overlay).is_empty());
  assert_eq!(fixture.entry(None, &background), b"haze bg");
  assert_eq!(
    fixture.entry(None, &format!("{SQUADS}g1/haze_vertical_psd.vtex_c")),
    b"haze"
  );
}

/// A pick's vertical alone: the HUD falls back to it, so no other portrait of
/// that hero is taken from the base game even when a hidden pak backfills it.
#[test]
fn a_hero_takes_every_portrait_from_one_source() {
  let fixture = fixture();
  let gloat = portrait("haze", "card_gloat");
  let mut vanilla = VANILLA.to_vec();
  vanilla.push((&gloat, b"vanilla gloat"));
  pack(&game_pak01(&fixture.game), &vanilla);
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
  assert!(native_portraits(&overlay).is_empty());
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
  pack(&game_pak01(&fixture.game), &vanilla);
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

  assert_eq!(
    fixture.apply_cards(None, &[], &["500"], true),
    SquadsOverlayOutcome::Applied
  );
  let overlay = fixture.overlay(None);
  assert_eq!(
    native_portraits(&overlay),
    [gloat.as_str(), vertical.as_str()]
  );
  assert_eq!(fixture.entry(None, &vertical), b"vanilla yamato");
  assert_eq!(fixture.entry(None, &gloat), b"vanilla gloat");
  assert_eq!(
    squads_entries(&overlay),
    squads(2, &["yamato_vertical", "yamato_card_gloat", "marker"])
  );
}

#[test]
fn toggling_native_cards_rebuilds_the_overlay() {
  let fixture = fixture();
  let (vertical, card) = (portrait("haze", "vertical"), portrait("haze", "card"));
  let skin = fixture.skin(None, "100", &[(&vertical, b"haze"), (&card, b"haze card")]);
  let skins = std::slice::from_ref(&skin);

  assert_eq!(
    fixture.apply_cards(None, skins, &[], false),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(
    fixture.apply_cards(None, skins, &[], false),
    SquadsOverlayOutcome::Unchanged
  );
  assert_eq!(
    fixture.apply_cards(None, skins, &[], true),
    SquadsOverlayOutcome::Applied
  );
  let overlay = fixture.overlay(None);
  assert_eq!(
    native_portraits(&overlay),
    [card.as_str(), vertical.as_str()]
  );
  assert_eq!(fixture.entry(None, &card), b"haze card");
  assert_eq!(fixture.entry(None, &vertical), b"haze");
  assert_eq!(
    squads_entries(&overlay),
    squads(2, &["haze_vertical", "marker"])
  );
  assert_eq!(
    fixture.apply_cards(None, skins, &[], true),
    SquadsOverlayOutcome::Unchanged
  );
  assert_eq!(
    fixture.apply_cards(None, skins, &[], false),
    SquadsOverlayOutcome::Applied
  );
  assert!(native_portraits(&fixture.overlay(None)).is_empty());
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

/// Skin A, mounted at launch, then hidden for skin B.
const SKIN_A: Files = &[
  (MODEL, b"a model"),
  ("panorama/images/heroes/hero_card_psd.vtex_c", b"a card"),
  ("materials/heroes/hero/skin.vmat_c", b"a material"),
  ("materials/heroes/hero/a_only.vmat_c", b"a only"),
  ("sounds/hero/voice.vsnd_c", b"a voice"),
  ("soundevents/hero/hero.vsndevts_c", b"a events"),
  ("maps/ui/hero_prefabs/hero.vpk", b"a scene"),
  (
    "panorama/images/hud/abilities/hero/ult_psd.vtex_c",
    b"a icon",
  ),
  (
    "resource/localization/citadel_heroes/citadel_heroes_english.txt",
    b"a text",
  ),
  ("README.txt", b"a readme"),
  ("_vrad3/scene_info.kv3", b"a bake"),
];

const SKIN_B: Files = &[
  (MODEL, b"b model"),
  (
    "panorama/images/hud/abilities/hero/ult_psd.vtex_c",
    b"b icon",
  ),
];

/// The base game's scene for the hero, a loose file beside pak01.
const BASE_SCENE: (&str, &[u8]) = ("maps/ui/hero_prefabs/hero.vpk", b"base scene");

fn bytes_of(files: Files, path: &str) -> Option<Vec<u8>> {
  files
    .iter()
    .find(|(name, _)| *name == path)
    .map(|(_, bytes)| bytes.to_vec())
}

/// The rule behind a swap: each file of A is served from B or the base game,
/// named as kept until the game restarts, or never read by the game.
#[test]
fn every_file_of_a_hidden_skin_is_replaced_kept_or_dead() {
  let temp = tempfile::tempdir().unwrap();
  let map = temp.path().join("start.vpk");
  pack(&map, MAP_FILES);
  let vanilla = temp.path().join("pak01_dir.vpk");
  pack(&vanilla, VANILLA);
  let scene = temp.path().join(BASE_SCENE.0);
  fs::create_dir_all(scene.parent().unwrap()).unwrap();
  fs::write(&scene, BASE_SCENE.1).unwrap();
  let a = temp.path().join("pak500_dir.vpk");
  pack(&a, SKIN_A);
  let b = temp.path().join("b.vpk");
  pack(&b, SKIN_B);
  let work = temp.path().join("work");
  fs::create_dir_all(&work).unwrap();

  let Ok(built) = build::build_overlay(
    &map,
    &Resolved {
      shown: vec![vec![b]],
      hidden: vec![a],
    },
    &vanilla,
    &work,
    build::MAX_SKIN_BYTES,
    0,
    false,
  ) else {
    panic!("the overlay did not build");
  };

  let overlay = VpkArchive::open(&built.path).unwrap();
  for (path, _) in SKIN_A {
    let packed = overlay.extract_entry(path).ok();
    match build::classify(path) {
      build::PathClass::Overlay if path.ends_with("_card_psd.vtex_c") => {
        assert!(
          built.launch_only.kept.contains(*path) && packed.is_none(),
          "{path}"
        );
      }
      build::PathClass::Overlay => assert_eq!(
        packed,
        bytes_of(SKIN_B, path)
          .or_else(|| bytes_of(VANILLA, path))
          .or_else(|| bytes_of(&[BASE_SCENE], path)),
        "{path}"
      ),
      build::PathClass::LaunchOnly => {
        assert!(
          built.launch_only.kept.contains(*path) && packed.is_none(),
          "{path}"
        );
      }
      build::PathClass::Dead => {
        assert!(
          packed.is_none() && !built.launch_only.kept.contains(*path),
          "{path}"
        );
      }
    }
  }
  assert_eq!(
    built.launch_only.waiting.into_iter().collect::<Vec<_>>(),
    ["panorama/images/hud/abilities/hero/ult_psd.vtex_c"]
  );
}

#[test]
fn a_pick_shipping_a_scene_replaces_the_hidden_skins_scene() {
  let fixture = fixture();
  let scene = "maps/ui/hero_prefabs/hero.vpk";
  fixture.mount(None, "500", &[(MODEL, b"a model"), (scene, b"a scene")]);
  let pick = fixture.skin(None, "100", &[(MODEL, b"b model"), (scene, b"b scene")]);

  assert_eq!(
    fixture.apply_hiding(None, &[pick], &["500"]),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(fixture.entry(None, scene), b"b scene");
}

#[test]
fn only_scene_archives_at_the_top_of_a_scene_folder_are_packed_and_never_sound_events() {
  assert_eq!(
    build::classify("maps/ui/hero_shop/hero_shop.vpk"),
    build::PathClass::Overlay
  );
  for path in [
    "soundevents/hero/hero.vsndevts_c",
    "maps/ui/team_reveal_hero/hero.vpk",
    "maps/start.vpk",
  ] {
    assert_eq!(
      build::classify(path),
      build::PathClass::LaunchOnly,
      "{path}"
    );
  }
  assert_eq!(
    build::classify("maps/ui/hero_prefabs/tengu/worldnodes/mesh.vmdl_c"),
    build::PathClass::Dead
  );
}

#[test]
fn materials_outside_the_materials_folder_are_packed() {
  for path in [
    "materials2/pocket_body.vmat_c",
    "materials3/pocket_gun_color_png_5584056e.vtex_c",
    "makotobody.vmat_c",
    "makotobody_vmat_g_tnormalroughness_d52512a9.vtex_c",
  ] {
    assert_eq!(build::classify(path), build::PathClass::Overlay, "{path}");
  }
  for path in [
    "materialsx/a.vmat_c",
    "cache_357298885.soc",
    "tools_thumbnail_cache.sqlite3",
    "notes.vdata_c",
  ] {
    assert_ne!(build::classify(path), build::PathClass::Overlay, "{path}");
  }
}

#[test]
fn vindictas_minimap_icon_is_a_native_portrait() {
  let fixture = fixture();
  let icon = "panorama/images/heroes/hornet_sm_png.vtex_c";
  let pick = fixture.skin(None, "100", &[(MODEL, b"b model"), (icon, b"b icon")]);

  assert_eq!(fixture.apply(None, &[pick]), SquadsOverlayOutcome::Applied);
  assert!(!fixture.entries(None).contains(&icon.to_string()));
}

#[test]
fn two_picks_sharing_a_material_name_at_the_root_both_apply() {
  let fixture = fixture();
  let first = fixture.skin(
    None,
    "100",
    &[(MODEL, b"b model"), ("body.vmat_c", b"first")],
  );
  let second = fixture.skin(
    None,
    "200",
    &[
      ("models/heroes/other/other.vmdl_c", b"other"),
      ("body.vmat_c", b"second"),
    ],
  );

  assert_eq!(
    fixture.apply(None, &[first, second]),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(fixture.entry(None, "body.vmat_c"), b"first");
}

#[test]
fn a_patch_to_a_base_scene_alone_rebuilds_the_overlay() {
  let fixture = fixture();
  let scene = "maps/ui/hero_prefabs/hero.vpk";
  let base = game_pak01(&fixture.game).with_file_name(scene);
  fs::create_dir_all(base.parent().unwrap()).unwrap();
  fs::write(&base, b"base scene").unwrap();
  fixture.mount(None, "500", &[(MODEL, b"a model"), (scene, b"a scene")]);

  assert_eq!(
    fixture.apply_hiding(None, &[], &["500"]),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(fixture.entry(None, scene), b"base scene");

  fs::write(&base, b"patched base scene").unwrap();
  assert_eq!(
    fixture.apply_hiding(None, &[], &["500"]),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(fixture.entry(None, scene), b"patched base scene");
}

#[test]
fn game_art_named_like_a_tool_cache_is_still_packed() {
  assert_eq!(
    build::classify("materials/tools/tools_spawn_volume.vmat_c"),
    build::PathClass::Overlay
  );
  assert_eq!(
    build::classify("postprocessing/basepostprocess_deadlock.vpost_c"),
    build::PathClass::LaunchOnly
  );
}

#[test]
fn picks_for_two_heroes_sharing_a_compiler_default_texture_both_apply() {
  let fixture = fixture();
  let texture = "materials/default/default_ao_tga_559f1ac6.vtex_c";
  let first = fixture.skin(None, "100", &[(MODEL, b"b model"), (texture, b"first")]);
  let second = fixture.skin(
    None,
    "200",
    &[
      ("models/heroes/other/other.vmdl_c", b"other"),
      (texture, b"second"),
    ],
  );

  assert_eq!(
    fixture.apply(None, &[first, second]),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(fixture.entry(None, texture), b"first");
}

#[test]
fn launch_only_files_are_grouped_by_what_they_are_to_the_player() {
  let temp = tempfile::tempdir().unwrap();
  let a = temp.path().join("pak500_dir.vpk");
  let notes: (&str, &[u8]) = ("sounds/readme.txt", b"notes");
  pack(&a, &[SKIN_A, &[notes]].concat());
  let b = temp.path().join("b.vpk");
  let card = "panorama/images/heroes/hero_card_psd.vtex_c";
  pack(
    &b,
    &[
      (MODEL, b"b model"),
      (card, b"b card"),
      ("sounds/vo/hero/line_01.vsnd_c", b"b voice"),
    ],
  );
  let resolved = Resolved {
    shown: vec![vec![b]],
    hidden: vec![a],
  };

  let Ok(found) = build::launch_only(&resolved, false) else {
    panic!("the skins did not read");
  };
  let summary = found.summary(Vec::new());
  let group = |family, files| SquadsLaunchOnlyGroup { family, files };
  assert_eq!(
    summary.kept,
    [
      group(SquadsLaunchOnlyFamily::SoundEvents, 1),
      group(SquadsLaunchOnlyFamily::HeardSounds, 1),
      group(SquadsLaunchOnlyFamily::AbilityIcons, 1),
      group(SquadsLaunchOnlyFamily::HeroPortraits, 1),
      group(SquadsLaunchOnlyFamily::HeroText, 1),
    ]
  );
  assert_eq!(
    summary.waiting,
    [group(SquadsLaunchOnlyFamily::HeroPortraits, 1)]
  );

  let Ok(with_cards) = build::launch_only(&resolved, true) else {
    panic!("the skins did not read");
  };
  assert!(with_cards.waiting.is_empty());
}

#[test]
fn an_untracked_pak_is_matched_to_the_swap_by_hero() {
  let temp = tempfile::tempdir().unwrap();
  let a = temp.path().join("pak500_dir.vpk");
  pack(
    &a,
    &[("models/heroes_wip/wraith/wraith.vmdl_c", b"a model")],
  );
  let clips = temp.path().join("pak29_dir.vpk");
  pack(
    &clips,
    &[("models/heroes_wip/wraith/clips/run.vnmclip_c", b"clip")],
  );
  let other_card = temp.path().join("pak30_dir.vpk");
  pack(
    &other_card,
    &[("panorama/images/heroes/haze_card_psd.vtex_c", b"haze")],
  );
  let heroes_of = |pak: &PathBuf| match build::heroes_in([pak]) {
    Ok(heroes) => heroes,
    Err(_) => panic!("{} did not read", pak.display()),
  };

  let swapped = heroes_of(&a);
  assert_eq!(swapped, ["Wraith"].into());
  assert!(!heroes_of(&clips).is_disjoint(&swapped));
  assert!(heroes_of(&other_card).is_empty());
}

#[test]
fn picks_sharing_a_scene_every_hero_shares_both_apply() {
  let fixture = fixture();
  let scene = "maps/ui/hero_prefabs/common.vpk";
  let first = fixture.skin(None, "100", &[(MODEL, b"b model"), (scene, b"first")]);
  let second = fixture.skin(
    None,
    "200",
    &[
      ("models/heroes/other/other.vmdl_c", b"other"),
      (scene, b"second"),
    ],
  );

  assert_eq!(
    fixture.apply(None, &[first, second]),
    SquadsOverlayOutcome::Applied
  );
  assert_eq!(fixture.entry(None, scene), b"first");
}
