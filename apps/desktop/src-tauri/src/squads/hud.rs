//! The Squads icon HUD: a small addon that shows Squads hero portraits in the
//! game's top bar and kill feed.
//!
//! It is the game's own `hud.vxml_c` recompiled with one `<scripts>` include,
//! plus that script. The script only reads the map overlays next-match skins
//! write, so without them it does nothing. Built by
//! `assets/squads-hud/build.ps1`; see the README there.
//!
//! Its layout replaces the game's, so it is only mounted while the game's
//! layout is still the one it was built from. Anything else, including a pak
//! that can't be read, keeps it out.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use ts_rs::TS;
use vpk_parser::VpkParser;

use crate::errors::Error;
use crate::mod_manager::conflicts::{ModsShippingEntry, enabled_mods_shipping};
use crate::mod_manager::shard::ProfileBase;

/// The HUD's file in its mod's `files` folder in the mods store.
pub const SQUADS_HUD_FILE: &str = "squads-hud.vpk";

const PAK: &[u8] = include_bytes!("../../assets/squads-hud/squads_hud_icons_dir.vpk");

const HUD_LAYOUT: &str = "panorama/layout/hud.vxml_c";

/// The game's `hud.vxml_c` the bundled pak was built from (game build
/// 11287645), as `pak01_dir.vpk`'s directory lists it.
const BUILT_FROM: LayoutStamp = LayoutStamp {
  crc32: 0x0362_d47e,
  size: 12551,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
struct LayoutStamp {
  crc32: u32,
  size: u64,
}

/// The layout read from one version of `pak01_dir.vpk`, so a launch does not
/// parse its directory again until the game updates it.
#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
struct CachedLayout {
  pak_len: u64,
  pak_modified_nanos: u64,
  layout: Option<LayoutStamp>,
}

/// Whether the game's HUD layout is the one the bundled pak replaces.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum SquadsHudBase {
  Current,
  /// A game update changed the layout; the pak needs rebuilding.
  Changed,
  /// The game's pak or its layout entry could not be read.
  Unreadable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, rename_all = "camelCase")]
#[serde(rename_all = "camelCase")]
pub struct SquadsHudCheck {
  pub base: SquadsHudBase,
  /// False when the library's copy is not this app version's pak.
  pub library_copy_current: bool,
  /// Other enabled mods of the profile that ship their own HUD layout, and
  /// mounted VPKs no mod owns that do. They load before the icon HUD, so theirs
  /// is the one the game uses.
  pub hud_mods: ModsShippingEntry,
}

/// Writes the bundled pak to `destination`.
pub fn write_library_copy(destination: &Path) -> Result<(), Error> {
  if let Some(parent) = destination.parent() {
    fs::create_dir_all(parent)?;
  }
  fs::write(destination, PAK)?;
  Ok(())
}

pub fn check(
  pak01: Option<&Path>,
  cache_file: &Path,
  library_copy: Option<&Path>,
  profile: Option<&ProfileBase>,
  hud_mod_id: Option<&str>,
) -> SquadsHudCheck {
  let hud_mods = profile
    .map(|base| {
      enabled_mods_shipping(base, HUD_LAYOUT, hud_mod_id).unwrap_or_else(|error| {
        log::warn!("Could not look for mods that change the HUD: {error}");
        ModsShippingEntry::default()
      })
    })
    .unwrap_or_default();
  SquadsHudCheck {
    base: pak01.map_or(SquadsHudBase::Unreadable, |pak01| {
      base_status(pak01, cache_file, BUILT_FROM)
    }),
    library_copy_current: library_copy
      .is_some_and(|path| fs::read(path).is_ok_and(|bytes| bytes == PAK)),
    hud_mods,
  }
}

fn base_status(pak01: &Path, cache_file: &Path, expected: LayoutStamp) -> SquadsHudBase {
  match cached_layout(pak01, cache_file) {
    Ok(Some(layout)) if layout == expected => SquadsHudBase::Current,
    Ok(Some(_)) => SquadsHudBase::Changed,
    Ok(None) => SquadsHudBase::Unreadable,
    Err(error) => {
      log::warn!("Could not read the game's HUD layout: {error}");
      SquadsHudBase::Unreadable
    }
  }
}

fn cached_layout(pak01: &Path, cache_file: &Path) -> Result<Option<LayoutStamp>, Error> {
  let metadata = fs::metadata(pak01)?;
  let pak_len = metadata.len();
  let pak_modified_nanos = metadata
    .modified()?
    .duration_since(UNIX_EPOCH)
    .map_or(0, |since| {
      u64::try_from(since.as_nanos()).unwrap_or(u64::MAX)
    });

  let cached = fs::read(cache_file)
    .ok()
    .and_then(|bytes| serde_json::from_slice::<CachedLayout>(&bytes).ok());
  if let Some(cached) = cached
    && cached.pak_len == pak_len
    && cached.pak_modified_nanos == pak_modified_nanos
  {
    return Ok(cached.layout);
  }

  let layout = read_layout(pak01)?;
  let entry = CachedLayout {
    pak_len,
    pak_modified_nanos,
    layout,
  };
  // Only costs the next launch a re-read, so a failed write is just logged.
  if let Err(error) = serde_json::to_vec(&entry)
    .map_err(|error| Error::InvalidInput(error.to_string()))
    .and_then(|bytes| Ok(fs::write(cache_file, bytes)?))
  {
    log::warn!("Could not cache the game's HUD layout: {error}");
  }
  Ok(layout)
}

fn read_layout(pak01: &Path) -> Result<Option<LayoutStamp>, Error> {
  let entries = VpkParser::parse_directory_from_file(pak01)
    .map_err(|error| Error::InvalidInput(format!("Could not read {}: {error}", pak01.display())))?;
  Ok(
    entries
      .iter()
      .find(|entry| entry.full_path.eq_ignore_ascii_case(HUD_LAYOUT))
      .and_then(|entry| {
        Some(LayoutStamp {
          crc32: u32::from_str_radix(&entry.crc32_hex, 16).ok()?,
          size: u64::from(entry.preload_bytes) + u64::from(entry.entry_length),
        })
      }),
  )
}

/// The game's main pak, where its own HUD layout lives.
pub fn game_pak01(game_path: &Path) -> PathBuf {
  game_path.join("game").join("citadel").join("pak01_dir.vpk")
}

#[cfg(test)]
mod tests {
  use std::fs::FileTimes;
  use std::time::Duration;

  use super::*;
  use crate::mod_manager::shard::{ShardIndex, ShardLocator};
  use crate::mod_manager::vpk_manifest::ProfileVpkManifest;

  fn pack(output: &Path, files: &[(&str, &[u8])]) {
    let staging = tempfile::tempdir().unwrap();
    for (path, bytes) in files {
      let target = staging.path().join(path);
      fs::create_dir_all(target.parent().unwrap()).unwrap();
      fs::write(target, bytes).unwrap();
    }
    fs::create_dir_all(output.parent().unwrap()).unwrap();
    vpkmanager::pack_directory(staging.path(), output).unwrap();
  }

  /// A game pak holding `layout`, and the stamp its directory gives it.
  fn game_with_layout(dir: &Path, layout: &[u8]) -> (PathBuf, LayoutStamp) {
    let pak01 = dir.join("pak01_dir.vpk");
    pack(
      &pak01,
      &[
        (HUD_LAYOUT, layout),
        ("panorama/layout/other.vxml_c", b"other"),
      ],
    );
    let stamp = read_layout(&pak01).unwrap().unwrap();
    (pak01, stamp)
  }

  #[test]
  fn the_bundled_pak_is_the_layout_and_its_script() {
    let dir = tempfile::tempdir().unwrap();
    let copy = dir.path().join("files").join(SQUADS_HUD_FILE);
    write_library_copy(&copy).unwrap();

    let mut names: Vec<String> = VpkParser::parse_directory_from_file(&copy)
      .unwrap()
      .into_iter()
      .map(|entry| entry.full_path)
      .collect();
    names.sort();
    assert_eq!(names, [HUD_LAYOUT, "panorama/scripts/squads_icons.vjs_c"]);
  }

  #[test]
  fn reads_the_layout_size_and_crc_from_the_directory() {
    let dir = tempfile::tempdir().unwrap();
    let layout = b"compiled layout bytes";
    let (_, stamp) = game_with_layout(dir.path(), layout);

    assert_eq!(stamp.size, layout.len() as u64);
    assert_eq!(stamp.crc32, crc32_of(layout));
  }

  #[test]
  fn only_the_layout_it_was_built_from_is_current() {
    let dir = tempfile::tempdir().unwrap();
    let cache = dir.path().join("cache.json");
    let (pak01, stamp) = game_with_layout(dir.path(), b"retail layout");

    assert_eq!(base_status(&pak01, &cache, stamp), SquadsHudBase::Current);
    let other_crc = LayoutStamp {
      crc32: stamp.crc32 ^ 1,
      ..stamp
    };
    assert_eq!(
      base_status(&pak01, &cache, other_crc),
      SquadsHudBase::Changed
    );
    let other_size = LayoutStamp {
      size: stamp.size + 1,
      ..stamp
    };
    assert_eq!(
      base_status(&pak01, &cache, other_size),
      SquadsHudBase::Changed
    );
  }

  #[test]
  fn a_pak_without_the_layout_or_no_pak_at_all_keeps_the_hud_out() {
    let dir = tempfile::tempdir().unwrap();
    let cache = dir.path().join("cache.json");
    let pak01 = dir.path().join("pak01_dir.vpk");
    pack(&pak01, &[("panorama/layout/other.vxml_c", b"other")]);

    assert_eq!(
      base_status(&pak01, &cache, BUILT_FROM),
      SquadsHudBase::Unreadable
    );
    assert_eq!(
      base_status(&dir.path().join("missing.vpk"), &cache, BUILT_FROM),
      SquadsHudBase::Unreadable
    );
    let garbage = dir.path().join("garbage_dir.vpk");
    fs::write(&garbage, b"not a vpk").unwrap();
    assert_eq!(
      base_status(&garbage, &cache, BUILT_FROM),
      SquadsHudBase::Unreadable
    );
    assert_eq!(
      check(None, &cache, None, None, None).base,
      SquadsHudBase::Unreadable
    );
  }

  #[test]
  fn the_layout_is_cached_until_the_pak_changes_size_or_time() {
    let dir = tempfile::tempdir().unwrap();
    let cache = dir.path().join("cache.json");
    let (pak01, stamp) = game_with_layout(dir.path(), b"retail layout");
    assert_eq!(base_status(&pak01, &cache, stamp), SquadsHudBase::Current);

    // The cache answers for the same size and time, without reading the pak.
    let saved = fs::read(&cache).unwrap();
    let mut cached: CachedLayout = serde_json::from_slice(&saved).unwrap();
    let planted = LayoutStamp {
      crc32: 0xdead_beef,
      size: 7,
    };
    cached.layout = Some(planted);
    fs::write(&cache, serde_json::to_vec(&cached).unwrap()).unwrap();
    assert_eq!(base_status(&pak01, &cache, planted), SquadsHudBase::Current);

    // Same size, new time: read again.
    let file = fs::File::options().write(true).open(&pak01).unwrap();
    let later = fs::metadata(&pak01).unwrap().modified().unwrap() + Duration::from_secs(60);
    file
      .set_times(FileTimes::new().set_modified(later))
      .unwrap();
    drop(file);
    assert_eq!(base_status(&pak01, &cache, stamp), SquadsHudBase::Current);
    assert_eq!(base_status(&pak01, &cache, planted), SquadsHudBase::Changed);

    // New size: read again, and a game update shows as changed.
    fs::write(&cache, serde_json::to_vec(&cached).unwrap()).unwrap();
    game_with_layout(dir.path(), b"retail layout after an update");
    assert_eq!(base_status(&pak01, &cache, stamp), SquadsHudBase::Changed);
  }

  #[test]
  fn an_unwritable_cache_does_not_change_the_answer() {
    let dir = tempfile::tempdir().unwrap();
    let (pak01, stamp) = game_with_layout(dir.path(), b"retail layout");
    let cache = dir.path().join("no-such-dir").join("cache.json");

    assert_eq!(base_status(&pak01, &cache, stamp), SquadsHudBase::Current);
  }

  #[test]
  fn only_this_versions_pak_is_a_current_library_copy() {
    let dir = tempfile::tempdir().unwrap();
    let cache = dir.path().join("cache.json");
    let copy = dir.path().join(SQUADS_HUD_FILE);

    assert!(!check(None, &cache, Some(&copy), None, None).library_copy_current);
    write_library_copy(&copy).unwrap();
    assert!(check(None, &cache, Some(&copy), None, None).library_copy_current);
    fs::write(&copy, b"an older build").unwrap();
    assert!(!check(None, &cache, Some(&copy), None, None).library_copy_current);
  }

  #[test]
  fn names_other_enabled_mods_that_ship_a_hud_layout() {
    let root = tempfile::tempdir().unwrap();
    let base_dir = root.path().join("citadel").join("addons").join("profile");
    fs::create_dir_all(&base_dir).unwrap();
    let base = ProfileBase::new(&base_dir).unwrap();
    pack(
      &base_dir.join("pak01_dir.vpk"),
      &[(HUD_LAYOUT, b"a hud overhaul")],
    );
    pack(
      &base_dir.join("pak02_dir.vpk"),
      &[("models/hat.vmdl_c", b"hat")],
    );
    write_library_copy(&base_dir.join("pak03_dir.vpk")).unwrap();
    pack(
      &base_dir.join("_disabled_pak04_dir.vpk"),
      &[(HUD_LAYOUT, b"a disabled hud overhaul")],
    );
    let mut manifest = ProfileVpkManifest::default();
    for (id, vpk) in [
      ("hud-overhaul", "pak01_dir.vpk"),
      ("hat", "pak02_dir.vpk"),
      ("squads-hud", "pak03_dir.vpk"),
    ] {
      manifest.mark_enabled(
        id,
        vec![vpk.to_string()],
        Vec::new(),
        None,
        ShardIndex::FIRST,
      );
    }
    manifest.mark_disabled(
      "disabled-hud",
      vec!["_disabled_pak04_dir.vpk".into()],
      Vec::new(),
    );
    manifest.save(&base).unwrap();

    let cache = root.path().join("cache.json");
    let found = check(None, &cache, None, Some(&base), Some("squads-hud"));
    assert_eq!(found.hud_mods.mods, ["hud-overhaul"]);
    assert!(found.hud_mods.unmanaged.is_empty());
  }

  #[test]
  fn names_unmanaged_paks_with_a_hud_layout_and_skips_unreadable_ones() {
    let root = tempfile::tempdir().unwrap();
    let base_dir = root.path().join("citadel").join("addons").join("profile");
    fs::create_dir_all(&base_dir).unwrap();
    let base = ProfileBase::new(&base_dir).unwrap();
    fs::write(base_dir.join("pak01_dir.vpk"), b"not a vpk").unwrap();
    pack(
      &base_dir.join("pak02_dir.vpk"),
      &[(HUD_LAYOUT, b"a hud overhaul")],
    );
    pack(
      &base_dir.join("pak03_dir.vpk"),
      &[(HUD_LAYOUT, b"a hud the user copied in")],
    );
    pack(
      &base_dir.join("pak04_dir.vpk"),
      &[("models/hat.vmdl_c", b"hat")],
    );
    pack(
      &base_dir.join("_disabled_pak05_dir.vpk"),
      &[(HUD_LAYOUT, b"a disabled hud")],
    );
    let mut manifest = ProfileVpkManifest::default();
    for (id, vpk) in [
      ("broken", "pak01_dir.vpk"),
      ("hud-overhaul", "pak02_dir.vpk"),
    ] {
      manifest.mark_enabled(
        id,
        vec![vpk.to_string()],
        Vec::new(),
        None,
        ShardIndex::FIRST,
      );
    }
    manifest.save(&base).unwrap();

    let cache = root.path().join("cache.json");
    let found = check(None, &cache, None, Some(&base), None);
    assert_eq!(found.hud_mods.mods, ["hud-overhaul"]);
    assert_eq!(
      found.hud_mods.unmanaged,
      [ShardLocator::new(ShardIndex::FIRST, "pak03_dir.vpk")]
    );
  }

  fn crc32_of(bytes: &[u8]) -> u32 {
    let mut crc = 0xffff_ffffu32;
    for byte in bytes {
      crc ^= u32::from(*byte);
      for _ in 0..8 {
        crc = if crc & 1 == 1 {
          (crc >> 1) ^ 0xedb8_8320
        } else {
          crc >> 1
        };
      }
    }
    !crc
  }

  /// Checks the constants against a real install, read only:
  /// `DMM_GAME_PATH=/path/to/Deadlock cargo test --lib squads_hud -- --ignored`.
  #[test]
  #[ignore = "needs an installed game"]
  fn the_installed_game_matches_the_bundled_pak() {
    let game = std::env::var_os("DMM_GAME_PATH").expect("DMM_GAME_PATH");
    let pak01 = game_pak01(Path::new(&game));
    assert_eq!(read_layout(&pak01).unwrap(), Some(BUILT_FROM));
  }
}
