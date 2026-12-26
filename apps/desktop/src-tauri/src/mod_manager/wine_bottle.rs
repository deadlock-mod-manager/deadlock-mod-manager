//! Windows Steam inside a Wine prefix (a "bottle"). Deadlock ships no macOS
//! depot, so on a Mac the game usually lives in a bottle where Windows Steam
//! installed the Windows build. Steam's files there record Windows paths, which
//! only make sense through the bottle's `dosdevices/` drive links.

use std::collections::HashMap;
use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};

use keyvalues_parser::Vdf;

use crate::errors::Error;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Wrapper {
  CrossOver,
  Highball,
  Whisky,
  Other,
}

/// A prefix a wrapper manages, before we know whether it holds Steam.
struct Bottle {
  wrapper: Wrapper,
  name: String,
  prefix: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SteamBottle {
  pub wrapper: Wrapper,
  pub name: String,
  pub prefix: PathBuf,
  pub steam_root: PathBuf,
}

enum Layout {
  /// Every child folder is a prefix.
  Folders,
  /// Every child `.app` wrapper keeps its prefix at `Contents/SharedSupport/prefix`.
  AppWrappers,
  /// The folder itself is the prefix.
  Prefix,
}

struct Location {
  wrapper: Wrapper,
  dir: PathBuf,
  layout: Layout,
}

const STEAM_SUBPATHS: [&str; 2] = [
  "drive_c/Program Files (x86)/Steam",
  "drive_c/Program Files/Steam",
];

/// Where each wrapper keeps its prefixes, in the order they are searched.
fn locations(home: &Path) -> Vec<Location> {
  let support = home.join("Library/Application Support");
  let containers = home.join("Library/Containers");
  let mut locations = vec![
    Location {
      wrapper: Wrapper::CrossOver,
      dir: support.join("CrossOver/Bottles"),
      layout: Layout::Folders,
    },
    Location {
      wrapper: Wrapper::Highball,
      dir: highball_home(&support).join("bottles"),
      layout: Layout::Folders,
    },
  ];
  // The fork took over after the original was archived; both may hold bottles,
  // but only the fork handles whisky:// launch links.
  for (bundle, wrapper) in [
    ("com.franke.Whisky", Wrapper::Whisky),
    ("com.isaacmarovitz.Whisky", Wrapper::Other),
  ] {
    locations.push(Location {
      wrapper,
      dir: containers.join(bundle).join("Bottles"),
      layout: Layout::Folders,
    });
  }
  for dir in [
    home.join("Applications/Sikarugir"),
    PathBuf::from("/Applications/Sikarugir"),
  ] {
    locations.push(Location {
      wrapper: Wrapper::Other,
      dir,
      layout: Layout::AppWrappers,
    });
  }
  locations.push(Location {
    wrapper: Wrapper::Other,
    dir: support.join("MacVolvo/environment"),
    layout: Layout::Prefix,
  });
  locations
}

/// Highball moves its whole data folder when `config.json` sets `home`.
fn highball_home(support: &Path) -> PathBuf {
  let default = support.join("Highball");
  std::fs::read_to_string(default.join("config.json"))
    .ok()
    .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
    .and_then(|config| config.get("home")?.as_str().map(PathBuf::from))
    .unwrap_or(default)
}

fn child_dirs(dir: &Path) -> Vec<PathBuf> {
  let Ok(entries) = std::fs::read_dir(dir) else {
    return Vec::new();
  };
  let mut dirs: Vec<PathBuf> = entries
    .filter_map(Result::ok)
    .map(|entry| entry.path())
    .filter(|path| path.is_dir())
    .collect();
  dirs.sort();
  dirs
}

fn bottles_in(location: &Location) -> Vec<Bottle> {
  let bottle = |name: Option<&OsStr>, prefix: PathBuf| Bottle {
    wrapper: location.wrapper,
    name: name
      .map(|name| name.to_string_lossy().into_owned())
      .unwrap_or_default(),
    prefix,
  };
  match location.layout {
    // CrossOver's --bottle takes the whole folder name, dots included.
    Layout::Folders => child_dirs(&location.dir)
      .into_iter()
      .map(|dir| bottle(dir.file_name(), dir.clone()))
      .collect(),
    Layout::AppWrappers => child_dirs(&location.dir)
      .into_iter()
      .filter(|dir| dir.extension().is_some_and(|ext| ext == "app"))
      .map(|app| bottle(app.file_stem(), app.join("Contents/SharedSupport/prefix")))
      .collect(),
    Layout::Prefix => vec![bottle(location.dir.file_name(), location.dir.clone())],
  }
}

/// Every known bottle under `home` that holds a Windows Steam install.
pub fn find_steam_bottles(home: &Path) -> Vec<SteamBottle> {
  locations(home)
    .iter()
    .flat_map(bottles_in)
    .filter_map(|bottle| {
      let steam_root = STEAM_SUBPATHS
        .iter()
        .map(|subpath| bottle.prefix.join(subpath))
        .find(|path| path.is_dir())?;
      Some(SteamBottle {
        wrapper: bottle.wrapper,
        name: bottle.name,
        prefix: bottle.prefix,
        steam_root,
      })
    })
    .collect()
}

/// The prefix holding `path`: the parent of its `drive_c` ancestor. Works for
/// any wrapper, including a Steam folder the user picked by hand.
pub fn prefix_of(path: &Path) -> Option<&Path> {
  path
    .ancestors()
    .find(|ancestor| ancestor.file_name().is_some_and(|name| name == "drive_c"))?
    .parent()
}

pub(crate) fn resolved(path: &Path) -> PathBuf {
  std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

/// The bottle whose prefix holds `path`, such as the game or Steam folder.
pub fn bottle_for_path<'a>(bottles: &'a [SteamBottle], path: &Path) -> Option<&'a SteamBottle> {
  let path = resolved(path);
  bottles
    .iter()
    .find(|bottle| path.starts_with(resolved(&bottle.prefix)))
}

/// The bottle that installed the game at `game_path`: the one whose prefix
/// holds it, or else the one whose Steam installed it on another drive.
pub fn bottle_for_game<'a>(
  bottles: &'a [SteamBottle],
  game_path: &Path,
  app_id: u32,
) -> Option<&'a SteamBottle> {
  bottle_for_path(bottles, game_path).or_else(|| {
    let game_path = resolved(game_path);
    bottles.iter().find(|bottle| {
      find_app_dir(&bottle.steam_root, app_id).is_some_and(|dir| resolved(&dir) == game_path)
    })
  })
}

/// Whisky and Highball links name only the app, so the wrapper picks the
/// bottle itself when several of its bottles have it.
fn installed_in_another_bottle(bottle: &SteamBottle, bottles: &[SteamBottle], app_id: u32) -> bool {
  bottles.iter().any(|other| {
    other != bottle
      && other.wrapper == bottle.wrapper
      && find_app_dir(&other.steam_root, app_id).is_some()
  })
}

/// CrossOver's `wine` command, a wrapper that applies the bottle's graphics
/// backend and environment, unlike the raw Wine loader.
#[cfg(target_os = "macos")]
pub fn crossover_wine(home: &Path) -> Option<PathBuf> {
  [PathBuf::from("/Applications"), home.join("Applications")]
    .into_iter()
    .map(|apps| apps.join("CrossOver.app/Contents/SharedSupport/CrossOver/bin/wine"))
    .find(|wine| wine.is_file())
}

/// How to reach the Steam inside a bottle.
#[derive(Debug, PartialEq, Eq)]
pub enum BottleLaunch {
  /// Run `program` with `args`, then the arguments for Steam.
  Command {
    program: PathBuf,
    args: Vec<OsString>,
  },
  /// Open the wrapper's own link instead of the URI.
  Link(String),
}

/// Whisky and Highball links can only start an app by id, so anything but a
/// plain game launch (a server join, say) has to go through the wrapper, as
/// does a game the wrapper could start from another of its bottles. Other
/// wrappers can't be driven at all: running Wine ourselves would skip their
/// renderer settings.
pub fn bottle_launch(
  bottle: &SteamBottle,
  bottles: &[SteamBottle],
  steam_uri: &str,
  app_id: u32,
  crossover_wine: Option<PathBuf>,
) -> Result<BottleLaunch, Error> {
  let link_launch = || {
    steam_uri.starts_with(&format!("steam://run/{app_id}/"))
      && !installed_in_another_bottle(bottle, bottles, app_id)
  };
  match bottle.wrapper {
    Wrapper::CrossOver => Ok(BottleLaunch::Command {
      program: crossover_wine.ok_or(Error::CrossOverNotFound)?,
      args: vec![
        "--bottle".into(),
        bottle.name.clone().into(),
        "--".into(),
        bottle.steam_root.join("steam.exe").into(),
      ],
    }),
    Wrapper::Whisky if link_launch() => Ok(BottleLaunch::Link(format!(
      "whisky://launch?steam={app_id}"
    ))),
    Wrapper::Highball if link_launch() => Ok(BottleLaunch::Link(format!(
      "highball://play/steam/{app_id}"
    ))),
    _ => Err(Error::LaunchFromWrapper),
  }
}

/// Drive letters (lowercase) mapped to host paths by `<prefix>/dosdevices`.
fn drive_map(prefix: &Path) -> HashMap<char, PathBuf> {
  let dosdevices = prefix.join("dosdevices");
  let Ok(entries) = std::fs::read_dir(&dosdevices) else {
    return HashMap::new();
  };
  entries
    .filter_map(Result::ok)
    .filter_map(|entry| {
      let name = entry.file_name();
      // Only drive links ("c:"); Wine also creates "com1" and raw "c::" devices.
      let letter = match name.to_str()?.as_bytes() {
        [letter, b':'] if letter.is_ascii_alphabetic() => char::from(letter.to_ascii_lowercase()),
        _ => return None,
      };
      let link = entry.path();
      let target = match std::fs::read_link(&link) {
        Ok(target) if target.is_absolute() => target,
        Ok(target) => dosdevices.join(target),
        // Some prefixes use a real folder instead of a symlink.
        Err(_) => link,
      };
      Some((letter, target))
    })
    .collect()
}

/// The host path of a Windows path such as `D:\SteamLibrary`, or `None` when
/// the bottle does not map that drive. `z:` conventionally maps to `/`, so a
/// result can point outside the bottle.
fn host_path(drives: &HashMap<char, PathBuf>, windows_path: &str) -> Option<PathBuf> {
  let (drive, rest) = windows_path.split_once(':')?;
  let mut drive = drive.chars();
  let (Some(letter), None) = (drive.next(), drive.next()) else {
    return None;
  };
  let mut path = drives.get(&letter.to_ascii_lowercase())?.clone();
  path.extend(rest.split(['\\', '/']).filter(|part| !part.is_empty()));
  Some(path)
}

/// The library paths recorded in `libraryfolders.vdf`, as Steam wrote them.
fn recorded_library_paths(steam_root: &Path) -> Vec<String> {
  let Ok(text) = std::fs::read_to_string(steam_root.join("steamapps/libraryfolders.vdf")) else {
    return Vec::new();
  };
  let Ok(vdf) = keyvalues_parser::parse(&text).map(Vdf::from) else {
    log::warn!(
      "Could not parse libraryfolders.vdf in {}",
      steam_root.display()
    );
    return Vec::new();
  };
  let Some(folders) = vdf.value.get_obj() else {
    return Vec::new();
  };
  folders
    .iter()
    .filter(|(key, _)| key.parse::<u32>().is_ok())
    .filter_map(|(_, values)| {
      let path = values.first()?.get_obj()?.get("path")?.first()?.get_str()?;
      Some(path.to_owned())
    })
    .collect()
}

/// Host paths of every Steam library of a Steam install inside a bottle, the
/// install itself first. Libraries on drives the bottle no longer maps are
/// left out rather than guessed at.
fn library_dirs(steam_root: &Path) -> Vec<PathBuf> {
  let drives = prefix_of(steam_root).map(drive_map).unwrap_or_default();
  let mut dirs = vec![steam_root.to_path_buf()];
  for recorded in recorded_library_paths(steam_root) {
    match host_path(&drives, &recorded) {
      Some(dir) if !dirs.contains(&dir) => dirs.push(dir),
      Some(_) => {}
      None => log::warn!("Skipping Steam library on an unmapped drive: {recorded}"),
    }
  }
  dirs
}

/// The install folder of `app_id` in any library of a Steam install inside a
/// bottle.
pub fn find_app_dir(steam_root: &Path, app_id: u32) -> Option<PathBuf> {
  library_dirs(steam_root).into_iter().find_map(|dir| {
    let library = steamlocate::Library::from_dir(&dir).ok()?;
    let app = library.app(app_id)?.ok()?;
    Some(library.resolve_app_dir(&app)).filter(|path| path.is_dir())
  })
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::fs;

  const APP_ID: u32 = 1422450;

  fn steam_in(prefix: &Path) -> PathBuf {
    let steam = prefix.join("drive_c/Program Files (x86)/Steam");
    fs::create_dir_all(steam.join("steamapps")).unwrap();
    steam
  }

  fn install_app(library: &Path) -> PathBuf {
    let steamapps = library.join("steamapps");
    fs::create_dir_all(steamapps.join("common/Deadlock")).unwrap();
    fs::write(
      steamapps.join(format!("appmanifest_{APP_ID}.acf")),
      format!(
        "\"AppState\"\n{{\n\t\"appid\"\t\t\"{APP_ID}\"\n\t\"name\"\t\t\"Deadlock\"\n\t\"installdir\"\t\t\"Deadlock\"\n}}\n"
      ),
    )
    .unwrap();
    steamapps.join("common/Deadlock")
  }

  fn record_libraries(steam: &Path, paths: &[&str]) {
    let entries: String = paths
      .iter()
      .enumerate()
      .map(|(index, path)| {
        let escaped = path.replace('\\', "\\\\");
        format!("\t\"{index}\"\n\t{{\n\t\t\"path\"\t\t\"{escaped}\"\n\t}}\n")
      })
      .collect();
    fs::write(
      steam.join("steamapps/libraryfolders.vdf"),
      format!("\"libraryfolders\"\n{{\n{entries}}}\n"),
    )
    .unwrap();
  }

  /// Links `dosdevices/<x>:` to `target`, as Wine does. Drive names contain a
  /// colon, which Windows filenames can't, so these tests run on Unix only.
  #[cfg(unix)]
  fn map_drive(prefix: &Path, letter: char, target: &Path) {
    let dosdevices = prefix.join("dosdevices");
    fs::create_dir_all(&dosdevices).unwrap();
    fs::create_dir_all(target).unwrap();
    std::os::unix::fs::symlink(target, dosdevices.join(format!("{letter}:"))).unwrap();
  }

  #[test]
  fn translates_windows_paths_through_the_drive_map() {
    let drives = HashMap::from([
      ('c', PathBuf::from("/bottle/drive_c")),
      ('z', PathBuf::from("/")),
    ]);

    assert_eq!(
      host_path(&drives, r"C:\Program Files (x86)\Steam"),
      Some(PathBuf::from("/bottle/drive_c/Program Files (x86)/Steam"))
    );
    assert_eq!(
      host_path(&drives, r"z:\\Users\\me\\SteamLibrary"),
      Some(PathBuf::from("/Users/me/SteamLibrary"))
    );
    assert_eq!(host_path(&drives, r"D:\SteamLibrary"), None);
    assert_eq!(host_path(&drives, "relative/path"), None);
  }

  #[cfg(unix)]
  #[test]
  fn reads_only_drive_links_from_dosdevices() {
    let temp = tempfile::tempdir().unwrap();
    let c = temp.path().join("drive_c");
    map_drive(temp.path(), 'c', &c);
    fs::create_dir_all(temp.path().join("dosdevices/com1")).unwrap();
    fs::create_dir_all(temp.path().join("dosdevices/d::")).unwrap();

    assert_eq!(drive_map(temp.path()), HashMap::from([('c', c)]));
  }

  #[cfg(unix)]
  #[test]
  fn finds_the_game_in_a_library_on_another_bottle_drive() {
    let temp = tempfile::tempdir().unwrap();
    let prefix = temp.path().join("Bottles/Steam");
    let steam = steam_in(&prefix);
    let external = temp.path().join("External");
    map_drive(&prefix, 'd', &external);
    let game = install_app(&external.join("SteamLibrary"));
    record_libraries(
      &steam,
      &[
        r"C:\Program Files (x86)\Steam",
        r"D:\SteamLibrary",
        r"E:\Gone",
      ],
    );

    assert_eq!(find_app_dir(&steam, APP_ID), Some(game));
  }

  #[test]
  fn finds_the_game_in_the_install_itself_without_a_drive_map() {
    let temp = tempfile::tempdir().unwrap();
    let steam = steam_in(temp.path());
    let game = install_app(&steam);
    record_libraries(&steam, &[r"C:\Program Files (x86)\Steam"]);

    assert_eq!(find_app_dir(&steam, APP_ID), Some(game));
  }

  #[test]
  fn finds_steam_bottles_of_every_wrapper() {
    let home = tempfile::tempdir().unwrap();
    let support = home.path().join("Library/Application Support");
    steam_in(&support.join("CrossOver/Bottles/Deadlock.v2"));
    steam_in(&support.join("Highball/bottles/games"));
    steam_in(
      &home
        .path()
        .join("Library/Containers/com.franke.Whisky/Bottles/1234"),
    );
    steam_in(
      &home
        .path()
        .join("Library/Containers/com.isaacmarovitz.Whisky/Bottles/5678"),
    );
    steam_in(
      &home
        .path()
        .join("Applications/Sikarugir/Steam.app/Contents/SharedSupport/prefix"),
    );
    fs::create_dir_all(support.join("CrossOver/Bottles/NoSteam/drive_c")).unwrap();

    let found: Vec<(Wrapper, String)> = find_steam_bottles(home.path())
      .into_iter()
      .map(|bottle| (bottle.wrapper, bottle.name))
      .collect();

    assert_eq!(
      found,
      [
        (Wrapper::CrossOver, "Deadlock.v2".to_owned()),
        (Wrapper::Highball, "games".to_owned()),
        (Wrapper::Whisky, "1234".to_owned()),
        (Wrapper::Other, "5678".to_owned()),
        (Wrapper::Other, "Steam".to_owned()),
      ]
    );
  }

  #[test]
  fn follows_a_moved_highball_home() {
    let home = tempfile::tempdir().unwrap();
    let moved = home.path().join("Games/Highball");
    let config = home.path().join("Library/Application Support/Highball");
    fs::create_dir_all(&config).unwrap();
    fs::write(
      config.join("config.json"),
      serde_json::json!({ "home": moved }).to_string(),
    )
    .unwrap();
    steam_in(&moved.join("bottles/games"));

    let found = find_steam_bottles(home.path());

    assert_eq!(found.len(), 1);
    assert_eq!(
      found[0].steam_root,
      moved.join("bottles/games/drive_c/Program Files (x86)/Steam")
    );
  }

  fn bottle(wrapper: Wrapper) -> SteamBottle {
    SteamBottle {
      wrapper,
      name: "Steam Games".to_owned(),
      prefix: PathBuf::from("/Bottles/Steam Games"),
      steam_root: PathBuf::from("/Bottles/Steam Games/drive_c/Program Files (x86)/Steam"),
    }
  }

  #[test]
  fn launches_crossover_bottles_through_their_steam_exe() {
    let wine =
      PathBuf::from("/Applications/CrossOver.app/Contents/SharedSupport/CrossOver/bin/wine");

    assert_eq!(
      bottle_launch(
        &bottle(Wrapper::CrossOver),
        &[],
        "steam://connect/1.2.3.4:27015",
        APP_ID,
        Some(wine.clone())
      )
      .unwrap(),
      BottleLaunch::Command {
        program: wine,
        args: vec![
          "--bottle".into(),
          "Steam Games".into(),
          "--".into(),
          bottle(Wrapper::CrossOver)
            .steam_root
            .join("steam.exe")
            .into(),
        ],
      }
    );
    assert!(matches!(
      bottle_launch(
        &bottle(Wrapper::CrossOver),
        &[],
        "steam://run/1422450//",
        APP_ID,
        None
      ),
      Err(Error::CrossOverNotFound)
    ));
  }

  #[test]
  fn link_wrappers_only_start_the_game() {
    let launch = "steam://run/1422450//-novid";

    assert_eq!(
      bottle_launch(&bottle(Wrapper::Whisky), &[], launch, APP_ID, None).unwrap(),
      BottleLaunch::Link("whisky://launch?steam=1422450".to_owned())
    );
    assert_eq!(
      bottle_launch(&bottle(Wrapper::Highball), &[], launch, APP_ID, None).unwrap(),
      BottleLaunch::Link("highball://play/steam/1422450".to_owned())
    );
    for (wrapper, uri) in [
      (Wrapper::Whisky, "steam://connect/1.2.3.4:27015"),
      (Wrapper::Other, launch),
    ] {
      assert!(matches!(
        bottle_launch(&bottle(wrapper), &[], uri, APP_ID, None),
        Err(Error::LaunchFromWrapper)
      ));
    }
  }

  #[test]
  fn picks_the_bottle_that_holds_the_game() {
    let home = tempfile::tempdir().unwrap();
    let bottles_dir = home
      .path()
      .join("Library/Application Support/CrossOver/Bottles");
    steam_in(&bottles_dir.join("Other"));
    let game = install_app(&steam_in(&bottles_dir.join("Deadlock")));
    let bottles = find_steam_bottles(home.path());

    assert_eq!(
      bottle_for_game(&bottles, &game, APP_ID).map(|bottle| bottle.name.as_str()),
      Some("Deadlock")
    );
    assert_eq!(bottle_for_game(&bottles, home.path(), APP_ID), None);
  }

  #[test]
  fn leaves_link_launches_to_the_wrapper_when_two_of_its_bottles_have_the_game() {
    let home = tempfile::tempdir().unwrap();
    let bottles_dir = home
      .path()
      .join("Library/Containers/com.franke.Whisky/Bottles");
    install_app(&steam_in(&bottles_dir.join("A")));
    steam_in(&bottles_dir.join("B"));
    let bottles = find_steam_bottles(home.path());
    let launch = "steam://run/1422450//";

    assert_eq!(
      bottle_launch(&bottles[0], &bottles, launch, APP_ID, None).unwrap(),
      BottleLaunch::Link("whisky://launch?steam=1422450".to_owned())
    );
    install_app(&bottles[1].steam_root);
    assert!(matches!(
      bottle_launch(&bottles[0], &bottles, launch, APP_ID, None),
      Err(Error::LaunchFromWrapper)
    ));
  }

  #[cfg(unix)]
  #[test]
  fn picks_the_bottle_whose_library_on_another_drive_holds_the_game() {
    let home = tempfile::tempdir().unwrap();
    let bottles_dir = home
      .path()
      .join("Library/Application Support/CrossOver/Bottles");
    steam_in(&bottles_dir.join("A"));
    let prefix = bottles_dir.join("B");
    let steam = steam_in(&prefix);
    let external = home.path().join("External");
    map_drive(&prefix, 'd', &external);
    let game = install_app(&external.join("SteamLibrary"));
    record_libraries(
      &steam,
      &[r"C:\Program Files (x86)\Steam", r"D:\SteamLibrary"],
    );
    let bottles = find_steam_bottles(home.path());

    assert_eq!(
      bottle_for_game(&bottles, &game, APP_ID).map(|bottle| bottle.name.as_str()),
      Some("B")
    );
    assert_eq!(
      bottle_for_game(&bottles, &home.path().join("Elsewhere"), APP_ID),
      None
    );
  }

  #[test]
  fn finds_the_prefix_of_a_path_inside_it() {
    let steam = Path::new("/Bottles/Steam/drive_c/Program Files (x86)/Steam");

    assert_eq!(prefix_of(steam), Some(Path::new("/Bottles/Steam")));
    assert_eq!(prefix_of(Path::new("/Users/me/Steam")), None);
  }
}
