use super::*;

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
fn overlay_paths_are_start_hideout_and_sandbox_only() {
  let fixture = fixture();
  let maps = addons_dir(&fixture.game).join("profile_a").join("maps");
  assert!(is_overlay_path(&fixture.game, &maps.join("start.vpk")));
  assert!(is_overlay_path(&fixture.game, &maps.join("dl_hideout.vpk")));
  assert!(is_overlay_path(
    &fixture.game,
    &maps.join("new_player_basics.vpk")
  ));
  assert!(!is_overlay_path(
    &fixture.game,
    &maps.join("hero_testing.vpk")
  ));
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
