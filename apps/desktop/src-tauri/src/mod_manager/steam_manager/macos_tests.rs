use super::*;
use std::fs;
use std::path::Path;

/// A Steam install at `steam` with Deadlock in the separate `library`.
fn install(steam: &Path, library: &Path) -> (steamlocate::SteamDir, PathBuf) {
  let game = library.join("steamapps/common/Deadlock");
  fs::create_dir_all(&game).unwrap();
  fs::create_dir_all(steam.join("steamapps")).unwrap();
  fs::write(
    steam.join("steamapps/libraryfolders.vdf"),
    format!(
      "\"libraryfolders\" {{ \"0\" {{ \"path\" \"{}\" \"apps\" {{ \"{DEADLOCK_APP_ID}\" \"0\" }} }} }}",
      library.display()
    ),
  )
  .unwrap();
  fs::write(
    library.join(format!("steamapps/appmanifest_{DEADLOCK_APP_ID}.acf")),
    format!(
      "\"AppState\" {{ \"appid\" \"{DEADLOCK_APP_ID}\" \"name\" \"Deadlock\" \"installdir\" \"Deadlock\" }}"
    ),
  )
  .unwrap();
  (steamlocate::SteamDir::from_dir(steam).unwrap(), game)
}

#[test]
fn native_steam_owns_only_the_game_in_its_own_library() {
  let temp = tempfile::tempdir().unwrap();
  let (steam, game) = install(&temp.path().join("Steam"), &temp.path().join("drive"));
  let other_copy = temp.path().join("copy/Deadlock");
  fs::create_dir_all(&other_copy).unwrap();

  let steam_dirs = [steam];
  assert!(native_steam_has_game(&steam_dirs, &game));
  assert!(!native_steam_has_game(&steam_dirs, &other_copy));
}

#[test]
fn steam_in_a_bottle_is_not_native() {
  let temp = tempfile::tempdir().unwrap();
  let root = temp.path().join("bottle/drive_c/Steam");
  let (steam, game) = install(&root, &root);

  assert_eq!(
    find_game_in(&steam).unwrap().as_deref(),
    Some(game.as_path())
  );
  assert!(!native_steam_has_game(&[steam], &game));
}

#[test]
fn native_launch_names_the_steam_app_and_keeps_the_uri() {
  let request = native_steam_launch_request("steam://run/1422450//-console");

  assert_eq!(request.program(), Path::new("open"));
  assert_eq!(request.launcher_args(), ["-b", "com.valvesoftware.steam"]);
  assert_eq!(request.uri(), "steam://run/1422450//-console");
}
