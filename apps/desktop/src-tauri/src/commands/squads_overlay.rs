use crate::errors::Error;
use crate::squads::guard;
use crate::squads::overlay::{
  self, SquadsLaunchOnly, SquadsOverlayMap, SquadsOverlayOutcome, SquadsOverlaySkin,
  SquadsOverlayStatus, SquadsSwappableSkin,
};

/// Rebuilds the mounted profile's overlay to show exactly `skins` (one per
/// hero) and hide the mounted mods in `hidden`. At least one must be non-empty;
/// `remove_squads_overlays` takes them out. `native_cards` also packs the hero
/// portraits the game loads from their own paths.
#[tauri::command]
pub async fn apply_squads_overlay(
  map: SquadsOverlayMap,
  skins: Vec<SquadsOverlaySkin>,
  hidden: Vec<String>,
  native_cards: bool,
) -> Result<SquadsOverlayOutcome, Error> {
  overlay::apply_to_running_game(map, skins, hidden, native_cards).await
}

/// Where each skin of the profile the game mounted would be read from, as
/// `apply_squads_overlay` resolves it. `Mounted` is the skin shown since launch.
/// `None` when the game did not mount a DMM profile.
#[tauri::command]
pub async fn get_squads_swappable_skins(
  skins: Vec<SquadsOverlaySkin>,
) -> Result<Option<Vec<SquadsSwappableSkin>>, Error> {
  overlay::swappable_skins_in_running_game(skins).await
}

/// What showing `skins` and hiding `hidden` in the mounted profile leaves
/// until the game restarts, by family. `None` when the game did not mount a
/// DMM profile or a skin is not on disk.
#[tauri::command]
pub async fn get_squads_launch_only(
  skins: Vec<SquadsOverlaySkin>,
  hidden: Vec<String>,
  native_cards: bool,
) -> Result<Option<SquadsLaunchOnly>, Error> {
  overlay::launch_only_in_running_game(skins, hidden, native_cards).await
}

/// Removes every overlay DMM wrote, in any profile: when the feature is turned
/// off or the player leaves Squads. Startup, game exit, launch, profile
/// switches and app exit remove them on their own.
#[tauri::command]
pub async fn remove_squads_overlays() -> Result<SquadsOverlayOutcome, Error> {
  overlay::remove_all_overlays().await
}

#[tauri::command]
pub async fn get_squads_overlay_status() -> Result<SquadsOverlayStatus, Error> {
  overlay::status_of_overlays().await
}

/// Mirrors "hot swap and its matchmaking pause are on" into the guard thread.
#[tauri::command]
pub async fn set_matchmaking_guard(enabled: bool) -> Result<(), Error> {
  guard::set_watching(enabled);
  Ok(())
}
