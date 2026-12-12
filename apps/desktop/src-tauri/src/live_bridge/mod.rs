//! The live bridge HUD mod behind the Stats page's Live tab.
//!
//! The bridge is a script loaded by the game's own top-bar team layout. It reads
//! the scoreboard values the game puts on each top-bar player panel and prints
//! them to the console, where [`crate::live_match`] picks them up through
//! [`protocol`].
//!
//! The layout it hooks into belongs to the game and changes with patches, so the
//! VPK is built from the installed game on demand rather than shipped prebuilt:
//! the game's layout plus one `SCRIPTS` include, and the script itself.

pub mod protocol;

use std::fs;
use std::path::Path;
use std::sync::LazyLock;

use serde::Serialize;
use source2_model::vpk_extract::VpkArchive;
use ts_rs::TS;

use crate::errors::Error;
use crate::panorama::{self, LayoutError, ScriptInclude, replace_with};

/// The bridge's file in its mod's `files` folder in the mods store.
pub const LIVE_BRIDGE_FILE: &str = "dmm-live-bridge.vpk";

const BRIDGE_SOURCE: &str = include_str!("dmm_live_bridge.js");

const SCRIPT_RESOURCE: &str = "panorama/scripts/dmm_live_bridge.vjs_c";
const TEAM_LAYOUT: &str = "panorama/layout/citadel_hud_top_bar_team.vxml_c";

static SCRIPT: LazyLock<Vec<u8>> = LazyLock::new(|| {
  panorama::build_script(BRIDGE_SOURCE).expect("the bundled bridge script builds")
});

fn expected_layout(game_path: &Path) -> Result<Vec<u8>, LayoutError> {
  let pak_dir = game_path.join("game").join("citadel").join("pak01_dir.vpk");
  panorama::expected_layout(&pak_dir, TEAM_LAYOUT, ScriptInclude::List(SCRIPT_RESOURCE))
}

/// Writes the bridge VPK to `destination`, built from the game at `game_path`.
/// Concurrent builds each pack their own file, and the last to finish wins.
pub fn build(game_path: &Path, destination: &Path) -> Result<(), Error> {
  let layout = expected_layout(game_path)?;
  panorama::write_addon(
    destination,
    (TEAM_LAYOUT, &layout),
    (SCRIPT_RESOURCE, &SCRIPT),
  )
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum BridgeStatus {
  /// Not enabled in the profile, so the game does not load it.
  NotInstalled,
  /// Installed, and what a build right now would produce.
  Current,
  /// Built from an older game layout or an older bridge script.
  Outdated,
  /// The game's top-bar layout changed in a way this build cannot patch, so
  /// the installed bridge holds an old copy of it and should be turned off.
  Incompatible,
}

/// `installed` is the bridge's file in the profile's addons folder, as the
/// library recorded it when the mod was enabled.
pub fn status(game_path: &Path, installed: Option<&Path>) -> BridgeStatus {
  let Some(installed) = installed.filter(|path| path.is_file()) else {
    return BridgeStatus::NotInstalled;
  };
  let layout = match expected_layout(game_path) {
    Ok(layout) => layout,
    Err(LayoutError::Incompatible(error)) => {
      log::warn!("Live bridge: the game's top-bar layout cannot be patched: {error}");
      return BridgeStatus::Incompatible;
    }
    // Nothing to compare against, and an update would fail the same way. Not
    // knowing is reported as current so the user is not asked for an update
    // that cannot be built; the UI has no separate state for it.
    Err(LayoutError::Unreadable(error)) => {
      log::warn!("Live bridge: could not read the game's files: {error}");
      return BridgeStatus::Current;
    }
  };
  let installed = VpkArchive::open(installed).ok();
  let holds = |entry: &str, expected: &[u8]| {
    installed
      .as_ref()
      .and_then(|archive| archive.extract_entry(entry).ok())
      .is_some_and(|bytes| bytes == expected)
  };
  if holds(TEAM_LAYOUT, &layout) && holds(SCRIPT_RESOURCE, &SCRIPT) {
    BridgeStatus::Current
  } else {
    BridgeStatus::Outdated
  }
}

/// Rebuilds the library's copy of the bridge and copies it over the enabled
/// one, so the game loads the new build and turning the mod off and on again
/// does not bring the old one back. `installed` must hold the bridge and
/// nothing else: the name comes from the renderer, and a rebuild writes only
/// the bridge's two files, so any other addon, or a pack merging the bridge
/// with other mods, is left alone.
pub fn update(game_path: &Path, library_copy: &Path, installed: &Path) -> Result<(), Error> {
  let is_bridge = VpkArchive::open(installed).is_ok_and(|archive| {
    let mut entries = archive.list_entries();
    entries.sort();
    entries == [TEAM_LAYOUT, SCRIPT_RESOURCE]
  });
  if !is_bridge {
    return Err(Error::InvalidInput(format!(
      "{} is not the live bridge",
      installed.display()
    )));
  }
  build(game_path, library_copy)?;
  replace_with(installed, |temp| {
    fs::copy(library_copy, temp)?;
    Ok(())
  })
}

#[cfg(test)]
mod tests {
  use vpk_parser::VpkParser;

  use super::*;
  use crate::panorama::SCRIPT_TEMPLATE;
  use vpkmanager::source2::resource::Resource;

  #[test]
  fn the_script_carries_the_bridge_source() {
    let script = panorama::build_script(BRIDGE_SOURCE).unwrap();
    let resource = Resource::parse(&script).unwrap();

    assert_eq!(resource.data_block().unwrap(), BRIDGE_SOURCE.as_bytes());
  }

  /// Builds from a real install: `DMM_GAME_PATH=/path/to/Deadlock cargo test
  /// --lib live_bridge -- --ignored`.
  #[test]
  #[ignore = "needs an installed game"]
  fn builds_from_the_installed_game() {
    let game = std::env::var_os("DMM_GAME_PATH").expect("DMM_GAME_PATH");
    let game = Path::new(&game);
    let dir = tempfile::tempdir().unwrap();
    let out = dir.path().join("pak01_dir.vpk");
    build(game, &out).unwrap();

    let files = VpkParser::parse_directory_from_file(&out).unwrap();
    let names: Vec<&str> = files.iter().map(|file| file.full_path.as_str()).collect();
    assert!(names.contains(&SCRIPT_RESOURCE));
    assert!(names.contains(&TEAM_LAYOUT));
    assert_eq!(status(game, Some(&out)), BridgeStatus::Current);

    // A bridge from an older build: same layout, different script.
    let layout = expected_layout(game).unwrap();
    pack(
      &out,
      &[
        (TEAM_LAYOUT, layout.as_slice()),
        (SCRIPT_RESOURCE, SCRIPT_TEMPLATE),
      ],
    );
    assert_eq!(status(game, Some(&out)), BridgeStatus::Outdated);

    let copy = dir.path().join(LIVE_BRIDGE_FILE);
    update(game, &copy, &out).unwrap();
    assert_eq!(status(game, Some(&out)), BridgeStatus::Current);
    assert_eq!(fs::read(&copy).unwrap(), fs::read(&out).unwrap());
  }

  #[test]
  fn refuses_a_file_that_is_not_a_layout() {
    assert!(
      panorama::patch_layout(b"not a resource", ScriptInclude::List(SCRIPT_RESOURCE)).is_err()
    );
  }

  /// Packs `files` into `output`, the way an addon or the game's pak is laid out.
  fn pack(output: &Path, files: &[(&str, &[u8])]) {
    let staging = tempfile::tempdir().unwrap();
    for (path, bytes) in files {
      let target = staging.path().join(path);
      fs::create_dir_all(target.parent().unwrap()).unwrap();
      fs::write(target, bytes).unwrap();
    }
    vpkmanager::pack_directory(staging.path(), output).unwrap();
  }

  #[test]
  fn a_layout_the_bridge_cannot_patch_is_incompatible_not_current() {
    let game = tempfile::tempdir().unwrap();
    let citadel = game.path().join("game").join("citadel");
    // A game whose top-bar layout is no compiled layout the bridge knows.
    pack(
      &citadel.join("pak01_dir.vpk"),
      &[(TEAM_LAYOUT, b"a reshaped layout")],
    );
    let installed = citadel.join("addons").join("pak01_dir.vpk");
    pack(
      &installed,
      &[(TEAM_LAYOUT, b"old layout"), (SCRIPT_RESOURCE, b"script")],
    );

    assert_eq!(
      status(game.path(), Some(&installed)),
      BridgeStatus::Incompatible
    );
  }

  #[test]
  fn an_unreadable_game_is_not_called_incompatible() {
    let game = tempfile::tempdir().unwrap();
    let installed = game.path().join("addons").join("pak01_dir.vpk");
    pack(
      &installed,
      &[(TEAM_LAYOUT, b"layout"), (SCRIPT_RESOURCE, b"script")],
    );

    assert_eq!(status(game.path(), Some(&installed)), BridgeStatus::Current);
  }

  #[test]
  fn an_update_leaves_an_addon_that_is_not_the_bridge_alone() {
    let game = tempfile::tempdir().unwrap();
    let installed = game.path().join("addons").join("pak05_dir.vpk");
    pack(&installed, &[(TEAM_LAYOUT, b"someone else's layout")]);
    let before = fs::read(&installed).unwrap();

    let copy = game.path().join(LIVE_BRIDGE_FILE);
    assert!(update(game.path(), &copy, &installed).is_err());
    assert_eq!(fs::read(&installed).unwrap(), before);
  }

  #[test]
  fn an_update_leaves_a_pack_with_other_mods_alone() {
    let game = tempfile::tempdir().unwrap();
    let installed = game.path().join("addons").join("pak05_dir.vpk");
    pack(
      &installed,
      &[
        (TEAM_LAYOUT, b"layout"),
        (SCRIPT_RESOURCE, b"script"),
        ("panorama/images/other_mod.vtex_c", b"another mod"),
      ],
    );
    let before = fs::read(&installed).unwrap();

    let copy = game.path().join(LIVE_BRIDGE_FILE);
    assert!(update(game.path(), &copy, &installed).is_err());
    assert_eq!(fs::read(&installed).unwrap(), before);
  }
}
