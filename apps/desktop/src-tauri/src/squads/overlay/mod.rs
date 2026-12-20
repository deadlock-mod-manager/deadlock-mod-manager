//! Squads hot swap: friends' skins and the player's own picks, which the
//! running game picks up on its next match.
//!
//! The game opens map VPKs by name on every world load and searches the mounted
//! addons folder before `citadel/maps`, so `<profile addons>/maps/start.vpk`
//! holding the original map plus skin files applies the skins without a
//! restart. Addon paks, by contrast, are only read at startup.
//!
//! `start.vpk` loads with every match and is free in the hideout;
//! `dl_hideout.vpk` is held open in the hideout and free during a match;
//! `new_player_basics.vpk`, the sandbox, only for the skin test bench. Each is
//! built once its skins change and kept beside the record until its
//! destination is free.
//!
//! These commands run while the game runs, so they bypass the game guard; path
//! confinement is their protection. They take no path from the webview, and
//! only ever write or delete
//! `<addons>[/profile_*]/maps/{start,dl_hideout,new_player_basics}.vpk` and
//! their temp file. Deletion and overwriting are further limited to files
//! DMM wrote: an overlay carries DMM's marker entry.
//!
//! A skin pak mounted at launch cannot be unmounted. The overlay hides one by
//! shipping the game's own file, read from pak01, for every cosmetic path the
//! mounted pak ships and the new skin does not; the map file wins over addons.
//!
//! Overlays are for the game session they were built in. Rust removes them at
//! startup, when the game exits, before a launch, on a profile switch and as
//! DMM closes; the frontend only asks for skins or for their removal.

mod apply;
mod build;
mod files;
mod lifecycle;
mod log_gate;
mod probe;
mod record;
mod resolve;
mod space;

use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub(crate) use apply::apply_to_running_game;
pub(crate) use lifecycle::{
  init, remove_after_game_exit, remove_all_overlays, remove_before_launch, remove_for_guard,
  remove_for_profile_switch, remove_on_exit, status_of_overlays, sweep_leftovers_once,
};
pub(crate) use resolve::{launch_only_in_running_game, swappable_skins_in_running_game};

/// One overlay operation at a time: the reception poll, launch and the
/// settings toggle can all reach these files.
static OVERLAY_LOCK: Mutex<()> = Mutex::new(());

pub(in crate::squads) fn lock() -> MutexGuard<'static, ()> {
  OVERLAY_LOCK.lock().unwrap_or_else(PoisonError::into_inner)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Deserialize, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum SquadsOverlayMap {
  /// Loaded at the start of every match.
  Start,
  /// The hideout, about 300 MB. Never `dl_midtown.vpk`, the match map.
  DlHideout,
  /// The sandbox, about 300 MB, for the skin test bench: free in the hideout
  /// and held while the player is in the sandbox.
  NewPlayerBasics,
}

impl SquadsOverlayMap {
  const ALL: [Self; 3] = [Self::Start, Self::DlHideout, Self::NewPlayerBasics];

  fn file_name(self) -> &'static str {
    match self {
      Self::Start => "start.vpk",
      Self::DlHideout => "dl_hideout.vpk",
      Self::NewPlayerBasics => "new_player_basics.vpk",
    }
  }

  fn of_path(path: &Path) -> Option<Self> {
    let name = path.file_name()?.to_str()?;
    Self::ALL.into_iter().find(|map| map.file_name() == name)
  }
}

/// A skin to show: an installed or downloaded mod of the active profile.
#[derive(Debug, Clone, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SquadsOverlaySkin {
  pub mod_id: String,
  /// For a downloaded mod with several VPKs, the file-tree names to use, as
  /// `install_mod` would select them. Empty uses all. Ignored once installed.
  #[serde(default)]
  pub vpk_names: Vec<String>,
}

/// Where a skin's VPKs are found, as the overlay reads them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum SquadsSkinSource {
  /// Enabled in the profile the game mounted: on screen since launch.
  Mounted,
  /// Downloaded or disabled, in that profile's folder.
  Profile,
  /// Only in DMM's mod library.
  Library,
  /// Cannot show without installing it: files missing, an archive not
  /// unpacked yet, or a file pick that matches no single VPK.
  Unavailable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SquadsSwappableSkin {
  pub mod_id: String,
  pub source: SquadsSkinSource,
}

/// What a group of launch-only files is to the player.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum SquadsLaunchOnlyFamily {
  /// Which sound plays for each of the hero's events.
  SoundEvents,
  /// The hidden skin's sound files: those already played this session keep
  /// playing until the game restarts.
  HeardSounds,
  AbilityIcons,
  /// Hero cards and icons in the menus, minimap and scoreboard.
  HeroPortraits,
  /// Hero names and descriptions.
  HeroText,
  /// Panorama layouts, styles, scripts and videos.
  Interface,
  /// Post-processing and scenes every hero shares.
  Scenes,
  /// Gameplay scripts and data.
  GameData,
  Other,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SquadsLaunchOnlyGroup {
  pub family: SquadsLaunchOnlyFamily,
  pub files: u32,
}

/// The files of a swap that only a game restart changes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SquadsLaunchOnly {
  /// Of the hidden skins: they stay until the game restarts.
  pub kept: Vec<SquadsLaunchOnlyGroup>,
  /// Of the shown skins: they show from the next launch.
  pub waiting: Vec<SquadsLaunchOnlyGroup>,
  /// Paks the game mounted that DMM does not track and that ship files of
  /// the swapped heroes: nothing hides them before the game restarts.
  pub untracked: Vec<String>,
}

/// What one overlay shows, and the mounted mods whose cosmetic files it hides.
#[derive(Clone, Copy)]
struct Wanted<'a> {
  skins: &'a [SquadsOverlaySkin],
  hidden: &'a [String],
  native_cards: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(
  tag = "kind",
  rename_all = "camelCase",
  rename_all_fields = "camelCase"
)]
pub enum SquadsOverlayRefusal {
  /// A skin file has the same path as a file of the map.
  MapOverlap {
    path: String,
  },
  /// Two picks ship the same file.
  SkinCollision {
    path: String,
  },
  /// The mod's VPKs are neither in the profile folder nor ready in the mod
  /// library.
  MissingSkin {
    mod_id: String,
  },
  /// The game's map changed while the overlay was built.
  OriginalChanged,
  /// A file DMM did not write is where the overlay goes; it is left alone.
  ForeignFile,
  /// The game did not mount the default profile or a `profile_*` folder.
  UnsupportedProfile,
  /// Only Windows can tell whether the game holds an overlay file open.
  UnsupportedPlatform,
  GameNotRunning,
  /// The matchmaking guard holds the skins out until back in the hideout.
  Matchmaking,
  TooLarge,
  /// A volume lacks the free space the copies of a build and its install
  /// need at once.
  LowDiskSpace {
    #[ts(type = "number")]
    needed: u64,
    #[ts(type = "number")]
    available: u64,
  },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum SquadsOverlayOutcome {
  Applied,
  Unchanged,
  /// The game holds the file open; retry later. start.vpk is free in the
  /// hideout, dl_hideout.vpk during a match or in the sandbox.
  Deferred,
  Refused {
    reason: SquadsOverlayRefusal,
  },
  Removed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SquadsOverlayStatus {
  pub installed: bool,
  /// An installed overlay was built from a map the game no longer ships.
  pub stale: bool,
  /// Maps whose overlay, as last written, the game holds open: it has loaded
  /// it, since a held destination is never written.
  pub loaded_by_game: Vec<SquadsOverlayMap>,
}

#[cfg(test)]
mod tests;
