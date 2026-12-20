use super::*;

#[test]
fn a_removal_lets_a_refused_build_run_again() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", &[("materials/map/floor.vmat_c", b"other")]);
  fixture.apply(None, std::slice::from_ref(&skin));
  assert!(!no_failures(&fixture.record));

  remove_all(&fixture.game, &fixture.record).unwrap();
  assert!(no_failures(&fixture.record));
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
  record
    .map(SquadsOverlayMap::Start)
    .installed
    .insert(blocked.clone(), Some(built));
  record.save(&fixture.record).unwrap();

  assert!(remove_all(&fixture.game, &fixture.record).is_err());
  assert!(blocked.is_dir());
  assert!(!fixture.overlay(Some("profile_a")).exists());
  assert_eq!(
    map_state(&fixture.record, SquadsOverlayMap::Start).installed
      [&fixture.overlay(Some("profile_a"))],
    None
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
  let start = record.map(SquadsOverlayMap::Start);
  start.installed.insert(original.clone(), None);
  start.installed.insert(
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

#[test]
fn an_overlay_from_before_the_marker_is_still_removed() {
  let fixture = fixture();
  let overlay = fixture.overlay(None);
  fs::create_dir_all(overlay.parent().unwrap()).unwrap();
  fs::write(&overlay, b"unmarked").unwrap();
  // As BUILD_VERSION 8 wrote it: no marker.
  let record = serde_json::json!({
    "maps": {
      "start": {
        "installed": {
          overlay.to_str().unwrap(): {
            "originalSha256": "",
            "fingerprint": "",
            "size": 8
          }
        }
      }
    },
    "skinHashes": {},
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
fn removal_sweeps_work_files_a_crash_left() {
  let fixture = fixture();
  let stray = work_root(&fixture.record).join(format!("{WORK_PREFIX}build.tmp"));
  fs::create_dir_all(stray.parent().unwrap()).unwrap();
  fs::write(&stray, b"build").unwrap();

  remove_all(&fixture.game, &fixture.record).unwrap();
  assert!(!stray.exists());
}
