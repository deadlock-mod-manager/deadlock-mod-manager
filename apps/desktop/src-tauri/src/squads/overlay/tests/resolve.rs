use super::*;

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
