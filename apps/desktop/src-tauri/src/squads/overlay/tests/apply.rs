use super::*;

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
  let state = record.map(SquadsOverlayMap::Start);
  let fingerprint = state.last_failure.take().unwrap().fingerprint;
  state.last_failure = Some(FailedBuild {
    fingerprint,
    failure: BuildFailure::Refused(SquadsOverlayRefusal::TooLarge),
  });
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
  assert!(no_failures(&fixture.record));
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
  let failed = map_state(&fixture.record, SquadsOverlayMap::Start).last_failure;
  assert!(matches!(
    failed,
    Some(FailedBuild {
      failure: BuildFailure::Failed(_),
      ..
    })
  ));
  assert!(apply().is_err());
  assert_eq!(
    map_state(&fixture.record, SquadsOverlayMap::Start).last_failure,
    failed
  );

  fixture.skin(None, "100", HERO);
  assert_eq!(apply().unwrap(), SquadsOverlayOutcome::Applied);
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

/// Removal has its own command; an apply with nothing to show writes nothing.
#[test]
fn an_apply_with_nothing_to_show_or_hide_is_rejected() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  fixture.apply(None, &[skin]);
  let before = fixture.files();

  assert!(fixture.try_apply(None, &[], &[]).is_err());
  assert_eq!(fixture.files(), before);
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

#[test]
fn a_base_game_update_rebuilds_a_hiding_overlay() {
  let fixture = fixture();
  fixture.mount(None, "500", LAUNCH_SKIN);
  fixture.apply_hiding(None, &[], &["500"]);

  pack(
    &game_pak01(&fixture.game),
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
  assert!(
    map_state(&fixture.record, SquadsOverlayMap::DlHideout)
      .pending
      .is_none()
  );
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
  assert!(no_failures(&fixture.record));
  drop(held);
  assert_eq!(
    fixture.apply_hideout(None, &[skin]),
    SquadsOverlayOutcome::Applied
  );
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
    fixture
      .apply_with(
        None,
        SquadsOverlayMap::DlHideout,
        Wanted {
          skins: std::slice::from_ref(&skin),
          hidden: &[],
          native_cards: false,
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
  assert!(no_failures(&fixture.record));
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
  let attempt = fixture
    .apply_with(
      None,
      SquadsOverlayMap::DlHideout,
      Wanted {
        skins: &skins,
        hidden: &[],
        native_cards: false,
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
    fixture.apply_with(
      None,
      SquadsOverlayMap::DlHideout,
      Wanted {
        skins: std::slice::from_ref(&skin),
        hidden: &[],
        native_cards: false,
      },
      &space::disk_volume,
    )
  };
  assert!(hideout().is_err());
  assert!(!has_failure(&fixture.record, SquadsOverlayMap::DlHideout));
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
fn the_sandbox_gets_its_own_overlay_which_removal_takes_out() {
  let fixture = fixture();
  pack(
    &original_map(&fixture.game, SquadsOverlayMap::NewPlayerBasics),
    &[("maps/new_player_basics/world.vwrld_c", b"sandbox world")],
  );
  let skin = fixture.skin(None, "100", HERO);
  let outcome = fixture
    .apply_with(
      None,
      SquadsOverlayMap::NewPlayerBasics,
      Wanted {
        skins: &[skin],
        hidden: &[],
        native_cards: false,
      },
      &space::disk_volume,
    )
    .unwrap();
  assert_eq!(outcome, SquadsOverlayOutcome::Applied);
  let sandbox = overlay_path(&fixture.game, None, SquadsOverlayMap::NewPlayerBasics).unwrap();
  assert!(sandbox.ends_with("maps/new_player_basics.vpk"));
  let archive = VpkArchive::open(&sandbox).unwrap();
  assert!(archive.contains_entry("maps/new_player_basics/world.vwrld_c"));
  assert_eq!(
    archive
      .extract_entry("models/heroes/hero/hero.vmdl_c")
      .unwrap(),
    b"model"
  );
  assert!(!fixture.overlay(None).exists());
  assert!(is_overlay_path(&fixture.game, &sandbox));

  assert_eq!(
    remove_all(&fixture.game, &fixture.record).unwrap(),
    SquadsOverlayOutcome::Removed
  );
  assert!(!sandbox.exists());
}

#[cfg(windows)]
#[test]
fn a_sandbox_the_game_holds_waits_without_building() {
  use std::os::windows::fs::OpenOptionsExt;

  let fixture = fixture();
  pack(
    &original_map(&fixture.game, SquadsOverlayMap::NewPlayerBasics),
    &[("maps/new_player_basics/world.vwrld_c", b"sandbox world")],
  );
  let skin = fixture.skin(None, "100", HERO);
  let sandbox = |skins: &[SquadsOverlaySkin]| {
    fixture
      .apply_with(
        None,
        SquadsOverlayMap::NewPlayerBasics,
        Wanted {
          skins,
          hidden: &[],
          native_cards: false,
        },
        &space::disk_volume,
      )
      .unwrap()
  };
  assert_eq!(
    sandbox(std::slice::from_ref(&skin)),
    SquadsOverlayOutcome::Applied
  );
  let overlay = overlay_path(&fixture.game, None, SquadsOverlayMap::NewPlayerBasics).unwrap();
  let next = fixture.skin(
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
    sandbox(&[skin.clone(), next.clone()]),
    SquadsOverlayOutcome::Deferred
  );
  assert!(
    map_state(&fixture.record, SquadsOverlayMap::NewPlayerBasics)
      .pending
      .is_none()
  );
  assert!(!pending_path(&fixture.record, SquadsOverlayMap::NewPlayerBasics).exists());
  drop(held);

  assert_eq!(sandbox(&[skin, next]), SquadsOverlayOutcome::Applied);
}
