//! Builds and installs one map's overlay for exactly the wanted skins.

use std::collections::BTreeSet;
use std::fs;
use std::io::ErrorKind;
use std::ops::ControlFlow;
use std::path::Path;

use sha2::{Digest, Sha256};

use super::build::{self, BuildError};
use super::files::{
  Removal, WORK_PREFIX, install, is_sharing_violation, original_map, overlay_path, owns_map,
  pending_path, remove_overlay, sweep_work, work_root,
};
use super::lifecycle::{blocking, mounted_game, record_path};
use super::log_gate::{forget_logged, log_outcome};
use super::probe::in_use;
use super::record::{BuildFailure, BuiltOverlay, FailedBuild, Record};
use super::resolve::{Resolved, SkinLookup, resolve_skins};
use super::space::{self, SpaceProbe};
use super::{
  SquadsOverlayMap, SquadsOverlayOutcome, SquadsOverlayRefusal, SquadsOverlaySkin, Wanted, lock,
};
use crate::errors::Error;
use crate::squads::guard;
use crate::squads::hud::game_pak01;

/// Bump when the build changes, so existing overlays are rebuilt.
const BUILD_VERSION: u32 = 11;
/// The HUD script looks for portraits in `g0` to `g63`.
const GENERATIONS: u8 = 64;

/// The game install, DMM's record of its overlays, the mod library, and how
/// free space is measured.
pub(super) struct OverlayEnv<'a> {
  pub(super) game_path: &'a Path,
  pub(super) record_path: &'a Path,
  pub(super) store: &'a Path,
  pub(super) space: SpaceProbe<'a>,
}

/// What a build for the wanted skins must produce.
struct Plan {
  resolved: Resolved,
  original_sha256: String,
  fingerprint: String,
  generation: u8,
  native_cards: bool,
}

fn refused(reason: SquadsOverlayRefusal) -> SquadsOverlayOutcome {
  SquadsOverlayOutcome::Refused { reason }
}

/// Builds the overlay of `profile` for exactly `wanted`, removing overlays
/// left in other profiles or built from an older map.
pub(super) fn apply(
  env: &OverlayEnv,
  profile: Option<&str>,
  map: SquadsOverlayMap,
  wanted: Wanted,
) -> Result<SquadsOverlayOutcome, Error> {
  if wanted.skins.is_empty() && wanted.hidden.is_empty() {
    return Err(Error::InvalidInput(
      "Nothing to show or hide; remove the overlays instead".into(),
    ));
  }
  let _lock = lock();
  if guard::holds() {
    return Ok(refused(SquadsOverlayRefusal::Matchmaking));
  }
  let Some(destination) = overlay_path(env.game_path, profile, map) else {
    return Ok(refused(SquadsOverlayRefusal::UnsupportedProfile));
  };
  let mut record = Record::load(env.record_path)?;
  let loaded = record.clone();
  sweep_work(env.record_path);
  let outcome = apply_with_record(env, &mut record, &destination, map, wanted);
  if let Ok(SquadsOverlayOutcome::Refused { reason }) = &outcome {
    log_outcome(map.file_name(), &format!("refused: {reason:?}"));
  }
  record.skin_hashes.retain(|path, _| path.is_file());
  if record != loaded {
    record.save(env.record_path)?;
  }
  outcome
}

fn apply_with_record(
  env: &OverlayEnv,
  record: &mut Record,
  destination: &Path,
  map: SquadsOverlayMap,
  wanted: Wanted,
) -> Result<SquadsOverlayOutcome, Error> {
  // Read in place, sharing it with the game; checked again before install to
  // catch a game update during the build.
  let original = original_map(env.game_path, map);
  if let Err(error) = fs::File::open(&original)
    && is_sharing_violation(&error)
  {
    log_outcome(map.file_name(), "deferred: the game holds the original map");
    return Ok(SquadsOverlayOutcome::Deferred);
  }
  let original_sha256 = record.file_sha256(&original)?;
  sweep_stale(env.game_path, record, destination)?;
  // A file there DMM did not write is the user's, and every later sweep would
  // delete it once overwritten.
  if fs::symlink_metadata(destination).is_ok()
    && !owns_map(destination, record.built(map, destination))
  {
    return Ok(refused(SquadsOverlayRefusal::ForeignFile));
  }
  let plan = match plan(env, record, destination, map, original_sha256, wanted)? {
    ControlFlow::Continue(plan) => plan,
    ControlFlow::Break(outcome) => return Ok(outcome),
  };
  // Only the bench rebuilds the sandbox, often while the player is in it: each
  // rebuild would replace the last one's unused build, so it waits instead.
  if map == SquadsOverlayMap::NewPlayerBasics && in_use(destination) {
    log_outcome(map.file_name(), "deferred: the game holds the destination");
    return Ok(SquadsOverlayOutcome::Deferred);
  }
  let built = match ensure_built(env, record, destination, map, &original, &plan)? {
    ControlFlow::Continue(built) => built,
    ControlFlow::Break(outcome) => return Ok(outcome),
  };
  install_built(
    env,
    record,
    destination,
    map,
    &original,
    built,
    &plan.resolved,
  )
}

/// Removes other profiles' overlays, and any of this profile's built from an
/// older map: a game update makes each map's overlay stale.
fn sweep_stale(game_path: &Path, record: &mut Record, destination: &Path) -> Result<(), Error> {
  let mut leftovers = Vec::new();
  for (map, path, built) in record.overlays() {
    if !path.exists() {
      continue;
    }
    let stale = match &built {
      Some(built) => built.original_sha256 != record.file_sha256(&original_map(game_path, map))?,
      None => false,
    };
    if path.parent() != destination.parent() || stale {
      leftovers.push((map, path, built));
    }
  }
  for (map, path, built) in leftovers {
    match remove_overlay(game_path, &path, built.as_ref())? {
      Removal::InUse => log::warn!(
        "Squads overlay {} is in use; removing it later",
        path.display()
      ),
      Removal::Removed | Removal::Absent => {
        record.map(map).installed.insert(path, None);
      }
    }
  }
  Ok(())
}

/// Resolves the wanted skins to the build they need. Stops when that build is
/// already installed or was refused or failed before.
fn plan(
  env: &OverlayEnv,
  record: &mut Record,
  destination: &Path,
  map: SquadsOverlayMap,
  original_sha256: String,
  wanted: Wanted,
) -> Result<ControlFlow<SquadsOverlayOutcome, Plan>, Error> {
  let addons = destination
    .parent()
    .and_then(Path::parent)
    .ok_or_else(|| Error::InvalidInput("Overlay path has no profile folder".into()))?;
  let resolved = match resolve_skins(&SkinLookup::load(addons, env.store)?, wanted)? {
    Ok(resolved) => resolved,
    Err(reason) => return Ok(ControlFlow::Break(refused(reason))),
  };
  let content = content_key(
    record,
    &resolved,
    &game_pak01(env.game_path),
    wanted.native_cards,
  )?;
  if record.generation_content != content {
    record.generation = (record.generation + 1) % GENERATIONS;
    record.generation_content = content;
  }
  let generation = record.generation;
  let fingerprint = fingerprint(
    map,
    &original_sha256,
    &record.generation_content,
    generation,
  );
  if let Some(built) = record.built(map, destination)
    && built.fingerprint == fingerprint
    && fs::metadata(destination).is_ok_and(|metadata| metadata.len() == built.size)
    // The game may hold its loaded overlay without read sharing: then it is the one installed.
    && (build::has_marker(destination) || in_use(destination))
  {
    // A pick taken back before its build could go in.
    if record.map(map).pending.take().is_some() {
      let _ = fs::remove_file(pending_path(env.record_path, map));
    }
    forget_logged(map.file_name());
    return Ok(ControlFlow::Break(SquadsOverlayOutcome::Unchanged));
  }
  if let Some(failed) = &record.map(map).last_failure
    && failed.fingerprint == fingerprint
  {
    return match &failed.failure {
      BuildFailure::Refused(reason) => Ok(ControlFlow::Break(refused(reason.clone()))),
      BuildFailure::Failed(message) => Err(Error::InvalidInput(message.clone())),
    };
  }
  Ok(ControlFlow::Continue(Plan {
    resolved,
    original_sha256,
    fingerprint,
    generation,
    native_cards: wanted.native_cards,
  }))
}

/// The pending build for `plan`, built now unless an earlier attempt left it.
/// Built as soon as the skins change, even while the game holds the
/// destination, so a retry only installs it.
fn ensure_built(
  env: &OverlayEnv,
  record: &mut Record,
  destination: &Path,
  map: SquadsOverlayMap,
  original: &Path,
  plan: &Plan,
) -> Result<ControlFlow<SquadsOverlayOutcome, BuiltOverlay>, Error> {
  let pending = pending_path(env.record_path, map);
  let state = record.map(map);
  if let Some(built) = &state.pending
    && built.fingerprint == plan.fingerprint
    && fs::metadata(&pending).is_ok_and(|metadata| metadata.len() == built.size)
  {
    return Ok(ControlFlow::Continue(built.clone()));
  }
  if state.pending.take().is_some() {
    let _ = fs::remove_file(&pending);
  }
  let root = work_root(env.record_path);
  // The build unpacks the map beside its archive, and the install copies
  // that archive into the addons folder later.
  let expected = expected_size(original, &plan.resolved)?;
  if let Some(reason) = space::check(
    env.space,
    &[(&root, expected.saturating_mul(2)), (destination, expected)],
  ) {
    return Ok(ControlFlow::Break(refused(reason)));
  }
  fs::create_dir_all(&root)?;
  let work = tempfile::Builder::new()
    .prefix(WORK_PREFIX)
    .tempdir_in(&root)?;
  let failure = |failure| FailedBuild {
    fingerprint: plan.fingerprint.clone(),
    failure,
  };
  let output = match build::build_overlay(
    original,
    &plan.resolved,
    &game_pak01(env.game_path),
    work.path(),
    build::MAX_SKIN_BYTES,
    plan.generation,
    plan.native_cards,
  ) {
    Ok(built) => {
      log_launch_only(map, "kept from hidden skins", &built.launch_only.kept);
      log_launch_only(
        map,
        "waiting for the next launch",
        &built.launch_only.waiting,
      );
      built.path
    }
    Err(BuildError::Refused(reason)) => {
      record.map(map).last_failure = Some(failure(BuildFailure::Refused(reason.clone())));
      return Ok(ControlFlow::Break(refused(reason)));
    }
    Err(BuildError::Failed(error)) => {
      if !is_transient(&error) {
        record.map(map).last_failure = Some(failure(BuildFailure::Failed(error.to_string())));
      }
      return Err(error);
    }
  };
  fs::rename(&output, &pending)?;
  let built = BuiltOverlay {
    original_sha256: plan.original_sha256.clone(),
    fingerprint: plan.fingerprint.clone(),
    size: fs::metadata(&pending)?.len(),
  };
  record.map(map).pending = Some(built.clone());
  Ok(ControlFlow::Continue(built))
}

/// Names the launch-only files a build leaves as they are, by folder.
fn log_launch_only(map: SquadsOverlayMap, what: &str, files: &BTreeSet<String>) {
  if files.is_empty() {
    return;
  }
  let folders: BTreeSet<&str> = files
    .iter()
    .map(|file| file.rsplit_once('/').map_or("", |(folder, _)| folder))
    .collect();
  log::info!(
    "Squads overlay {}: {} launch-only files {what} until the game restarts, in {folders:?}",
    map.file_name(),
    files.len()
  );
}

/// Copies the pending build into the game folder once its destination is free.
fn install_built(
  env: &OverlayEnv,
  record: &mut Record,
  destination: &Path,
  map: SquadsOverlayMap,
  original: &Path,
  built: BuiltOverlay,
  resolved: &Resolved,
) -> Result<SquadsOverlayOutcome, Error> {
  let pending = pending_path(env.record_path, map);
  if record.file_sha256(original)? != built.original_sha256 {
    record.map(map).pending = None;
    let _ = fs::remove_file(&pending);
    return Ok(refused(SquadsOverlayRefusal::OriginalChanged));
  }
  // The guard may have started a hold during the build.
  if guard::holds() {
    return Ok(refused(SquadsOverlayRefusal::Matchmaking));
  }
  // Probed before the copy: the game holds the hideout's file for as long as
  // the player stays there, and each retry would copy 300 MB for nothing.
  if in_use(destination) {
    log_outcome(map.file_name(), "deferred: the game holds the destination");
    return Ok(SquadsOverlayOutcome::Deferred);
  }
  if let Some(reason) = space::check(env.space, &[(destination, built.size)]) {
    return Ok(refused(reason));
  }
  // Recorded before the file exists, so a crash mid-install still leaves a
  // path the next sweep removes.
  record
    .map(map)
    .installed
    .entry(destination.to_path_buf())
    .or_insert(None);
  record.save(env.record_path)?;
  if !install(&pending, destination)? {
    log_outcome(
      map.file_name(),
      "deferred: the game opened the destination during the copy",
    );
    return Ok(SquadsOverlayOutcome::Deferred);
  }
  let state = record.map(map);
  state
    .installed
    .insert(destination.to_path_buf(), Some(built));
  state.pending = None;
  state.last_failure = None;
  if let Err(error) = fs::remove_file(&pending) {
    log::warn!("Could not delete a built Squads overlay: {error}");
  }
  // Every write is logged, even one that repeats the last counts.
  forget_logged(map.file_name());
  log_outcome(
    map.file_name(),
    &format!(
      "written: {} skin files shown, {} hidden",
      resolved.shown.iter().map(Vec::len).sum::<usize>(),
      resolved.hidden.len()
    ),
  );
  Ok(SquadsOverlayOutcome::Applied)
}

/// What the shown and hidden VPKs add to an overlay, whichever its map.
fn content_key(
  record: &mut Record,
  resolved: &Resolved,
  vanilla: &Path,
  native_cards: bool,
) -> Result<String, Error> {
  let mut hasher = Sha256::new();
  hasher.update(format!("{BUILD_VERSION}\n"));
  // Only when on, so the fingerprints of overlays built without it stay valid.
  if native_cards {
    hasher.update("native cards\n");
  }
  // In order: within a pick, the first VPK wins a shared path.
  for pick in &resolved.shown {
    let mut hashes = Vec::new();
    for path in pick {
      hashes.push(record.file_sha256(path)?);
    }
    hasher.update(format!("show:{}\n", hashes.join(",")));
  }
  let mut hashes = BTreeSet::new();
  for path in &resolved.hidden {
    hashes.insert(record.file_sha256(path)?);
  }
  for hash in hashes {
    hasher.update(format!("hide:{hash}\n"));
  }
  if !resolved.hidden.is_empty() {
    // Size and time rather than a hash: pak01's directory is large and every
    // patch rewrites it.
    let identity = fs::metadata(vanilla)
      .and_then(|metadata| Ok((metadata.len(), metadata.modified()?)))
      .ok();
    hasher.update(format!("vanilla:{identity:?}\n"));
    if let Some(game_folder) = vanilla.parent() {
      for scene in build::base_scenes_identity(game_folder) {
        hasher.update(format!("scene:{scene}\n"));
      }
    }
  }
  Ok(format!("{:x}", hasher.finalize()))
}

fn fingerprint(
  map: SquadsOverlayMap,
  original_sha256: &str,
  content_key: &str,
  generation: u8,
) -> String {
  let mut hasher = Sha256::new();
  hasher.update(format!(
    "{map:?}\n{original_sha256}\n{content_key}\n{generation}\n"
  ));
  format!("{:x}", hasher.finalize())
}

/// About the size of the built overlay: the map plus what skins and the base
/// game may add, which the build caps.
fn expected_size(original: &Path, resolved: &Resolved) -> Result<u64, Error> {
  let mut added = 0u64;
  for path in resolved.shown.iter().flatten().chain(&resolved.hidden) {
    added = added.saturating_add(fs::metadata(path)?.len());
  }
  Ok(fs::metadata(original)?.len() + added.min(build::MAX_SKIN_BYTES))
}

/// An IO failure that may pass on its own, such as a full disk or a file
/// another program locks, so it is not remembered as the build's outcome.
pub(super) fn is_transient(error: &Error) -> bool {
  matches!(error, Error::Io(io) if !matches!(io.kind(), ErrorKind::UnexpectedEof | ErrorKind::InvalidData))
}

/// Rebuilds the mounted profile's overlay to show exactly `skins` (one per
/// hero) and hide the mounted mods in `hidden`; `native_cards` also packs the
/// hero portraits the game loads from their own paths.
pub(crate) async fn apply_to_running_game(
  map: SquadsOverlayMap,
  skins: Vec<SquadsOverlaySkin>,
  hidden: Vec<String>,
  native_cards: bool,
) -> Result<SquadsOverlayOutcome, Error> {
  let record = record_path()?;
  if !cfg!(windows) {
    log_outcome(map.file_name(), "refused: only Windows is supported");
    return Ok(refused(SquadsOverlayRefusal::UnsupportedPlatform));
  }
  let game = mounted_game()?;
  if !game.running {
    log_outcome(map.file_name(), "refused: the game is not running");
    return Ok(refused(SquadsOverlayRefusal::GameNotRunning));
  }
  let Some(profile) = game.profile else {
    log_outcome(
      map.file_name(),
      "refused: the game did not mount a DMM profile",
    );
    return Ok(refused(SquadsOverlayRefusal::UnsupportedProfile));
  };
  blocking(move || {
    let env = OverlayEnv {
      game_path: &game.game_path,
      record_path: &record,
      store: &game.store,
      space: &space::disk_volume,
    };
    let wanted = Wanted {
      skins: &skins,
      hidden: &hidden,
      native_cards,
    };
    apply(&env, profile.as_deref(), map, wanted)
  })
  .await
}
