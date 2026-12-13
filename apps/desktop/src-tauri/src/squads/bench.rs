//! The skin test bench: a mod author's VPK, copied into the mod library each
//! time they rebuild it, so the next-match skins carry the newest build into
//! the next map the running game loads.
//!
//! It reads only the picked file and writes only `<mods store>/skin-bench/`:
//! the overlay commands keep taking no path from the webview.

use std::collections::HashSet;
use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use serde::Serialize;
use source2_model::vpk_extract::{VpkArchive, entry_key};
use tauri::Emitter;
use ts_rs::TS;

use super::overlay;
use crate::app_runtime::AppHandle;
use crate::commands::state::mods_store_path;
use crate::errors::Error;

pub const SKIN_BENCH_EVENT: &str = "skin-bench-updated";
/// The library id the overlay reads the copy under. Library mods are named
/// by a remote id or `local-<uuid>`, so none takes it.
pub(crate) const BENCH_MOD_ID: &str = "skin-bench";
const COPY_NAME: &str = "skin-bench.vpk";
/// How often the source is looked at. Polling rather than change events: it
/// still follows a build folder that is deleted and made again, a link, or a
/// volume that sends no events.
const POLL: Duration = Duration::from_millis(500);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SkinBench {
  pub source: String,
  /// The hero the copy's files name, as hero detection reports it.
  pub hero: Option<String>,
  /// Counts the copies, so each rebuild is told apart.
  pub revision: u32,
  /// Why the latest rebuild was not copied; the previous copy stays.
  pub error: Option<String>,
}

struct Bench {
  state: SkinBench,
  /// The store the copy went to. Moving the store is refused while a bench
  /// runs, so it stays the one the overlay reads.
  store: PathBuf,
  /// Tells a polling thread left by an earlier start that it is done.
  session: u64,
}

static BENCH: Mutex<Option<Bench>> = Mutex::new(None);
/// Never reused, so a thread slowed past a stop and a new start stays out.
static NEXT_SESSION: AtomicU64 = AtomicU64::new(1);

fn bench() -> MutexGuard<'static, Option<Bench>> {
  BENCH.lock().unwrap_or_else(PoisonError::into_inner)
}

fn bench_dir(store: &Path) -> PathBuf {
  store.join(BENCH_MOD_ID)
}

/// The picked path comes from the webview: an existing `.vpk` file, read only.
fn checked_source(path: &str) -> Result<PathBuf, Error> {
  let path = PathBuf::from(path);
  let is_vpk = path
    .extension()
    .is_some_and(|extension| extension.eq_ignore_ascii_case("vpk"));
  if !path.is_absolute() || !is_vpk || !path.is_file() {
    return Err(Error::InvalidInput(format!(
      "Not a VPK file: {}",
      path.display()
    )));
  }
  Ok(path)
}

/// The paths of a single-file VPK whose every entry lies inside it. A file
/// cut short mid-write, or the `_dir` part of a pak split in chunks, fails.
fn complete_vpk_paths(path: &Path) -> Result<Vec<String>, Error> {
  let not_readable = |error| Error::InvalidInput(format!("Not a readable VPK: {error}"));
  let archive = VpkArchive::open(path).map_err(not_readable)?;
  let paths = archive.list_entries();
  if paths.is_empty() {
    return Err(Error::InvalidInput("The VPK has no files".into()));
  }
  let mut seen = HashSet::with_capacity(paths.len());
  for entry in &paths {
    // Lookups always return the first record for a normalized path.
    if !seen.insert(entry_key(entry)) {
      return Err(Error::InvalidInput(format!("Duplicate VPK entry: {entry}")));
    }
    let size = archive
      .entry_size(entry)
      .ok_or_else(|| Error::InvalidInput(format!("Not a readable VPK: {entry} has no size")))?;
    if size > 0 {
      archive
        .read_entry_range(entry, size - 1, 1)
        .map_err(not_readable)?;
    }
  }
  Ok(paths)
}

/// Copies `source` over the bench's copy once it reads as a complete VPK, and
/// returns the hero its files name. A failed copy leaves the previous one.
fn copy_build(source: &Path, store: &Path) -> Result<Option<String>, Error> {
  let dir = bench_dir(store);
  let files = dir.join("files");
  fs::create_dir_all(&files)?;
  // Beside `files`, which the overlay lists for `.vpk` copies.
  let mut temp = tempfile::NamedTempFile::new_in(&dir)?;
  io::copy(
    &mut io::BufReader::with_capacity(1 << 20, fs::File::open(source)?),
    temp.as_file_mut(),
  )?;
  let paths = complete_vpk_paths(temp.path())?;
  let hero = hero_parser::detect_hero_from_paths(&paths).hero;
  // Not while an overlay build reads the previous copy.
  let _overlays = overlay::lock();
  temp
    .persist(files.join(COPY_NAME))
    .map_err(|error| error.error)?;
  Ok(hero)
}

/// What the file system says of the source between two looks.
type Stamp = Option<(u64, SystemTime)>;

fn stamp(path: &Path) -> Stamp {
  let metadata = fs::metadata(path).ok()?;
  Some((metadata.len(), metadata.modified().ok()?))
}

const RETRY_DELAY: Duration = Duration::from_secs(5);

struct RebuildWatch {
  last: Stamp,
  next_attempt: Option<Instant>,
}

impl RebuildWatch {
  fn new(copied: Stamp) -> Self {
    Self {
      last: copied,
      next_attempt: None,
    }
  }

  fn poll(
    &mut self,
    source: &Path,
    store: &Path,
    observed: Stamp,
    now: Instant,
  ) -> Option<Result<Option<String>, Error>> {
    if observed != self.last {
      self.last = observed;
      // Build tools write in several steps. Wait for a second matching poll.
      self.next_attempt = observed.map(|_| now);
      return None;
    }
    if now < self.next_attempt? {
      return None;
    }
    let result = copy_build(source, store);
    // Invalid archives need another build. A locked file can recover on its own.
    self.next_attempt = matches!(result, Err(Error::Io(_))).then_some(now + RETRY_DELAY);
    Some(result)
  }
}

fn follow(app_handle: &AppHandle, source: &Path, session: u64, copied: Stamp) {
  let mut watch = RebuildWatch::new(copied);
  loop {
    std::thread::sleep(POLL);
    let observed = stamp(source);
    let mut guard = bench();
    let Some(current) = guard.as_mut().filter(|bench| bench.session == session) else {
      return;
    };
    let Some(result) = watch.poll(source, &current.store, observed, Instant::now()) else {
      continue;
    };
    match result {
      Ok(hero) => {
        current.state.revision += 1;
        current.state.hero = hero;
        current.state.error = None;
        log::info!("Skin test bench copied build {}", current.state.revision);
      }
      Err(error) => {
        let message = error.to_string();
        if current.state.error.as_ref() == Some(&message) {
          continue;
        }
        log::warn!("Skin test bench could not copy a rebuild: {message}");
        current.state.error = Some(message);
      }
    }
    // Sent under the lock, so a stop answers only after it.
    if let Err(error) = app_handle.emit(SKIN_BENCH_EVENT, current.state.clone()) {
      log::warn!("Failed to report a skin test bench copy: {error}");
    }
  }
}

/// Copies `source` and follows its rebuilds, replacing any bench running.
/// Nothing changes when the first copy fails.
pub fn start(app_handle: AppHandle, source: &str) -> Result<SkinBench, Error> {
  let source = checked_source(source)?;
  let mut guard = bench();
  let store = mods_store_path()?;
  // Taken before the copy, so a rebuild during it is copied next.
  let copied = stamp(&source);
  let session = NEXT_SESSION.fetch_add(1, Ordering::Relaxed);
  let revision = guard.as_ref().map_or(1, |bench| bench.state.revision + 1);
  // Spawn before replacing the copy. The follower must acquire this lock
  // and find its session before it can write anything.
  let followed = source.clone();
  std::thread::Builder::new()
    .name("skin-bench".into())
    .spawn(move || follow(&app_handle, &followed, session, copied))?;
  let hero = copy_build(&source, &store)?;
  let state = SkinBench {
    source: source.display().to_string(),
    hero,
    revision,
    error: None,
  };
  log::info!("Skin test bench follows {}", source.display());
  *guard = Some(Bench {
    state: state.clone(),
    store,
    session,
  });
  Ok(state)
}

fn remove_copy(store: &Path) -> Result<(), Error> {
  let _overlays = overlay::lock();
  match fs::remove_dir_all(bench_dir(store)) {
    Err(error) if error.kind() != ErrorKind::NotFound => Err(error.into()),
    _ => Ok(()),
  }
}

/// Stops following the source and deletes the bench's copy. A copy that
/// cannot be deleted now goes at the next launch.
pub fn stop() {
  if let Some(stopped) = bench().take()
    && let Err(error) = remove_copy(&stopped.store)
  {
    log::warn!("Could not delete the skin test bench copy; it goes at the next launch: {error}");
  }
}

/// Deletes a copy an earlier run left, unless a bench already runs.
pub fn remove_leftover() {
  let guard = bench();
  if guard.is_none()
    && let Err(error) = mods_store_path().and_then(|store| remove_copy(&store))
  {
    log::warn!("Could not delete a skin test bench copy an earlier run left: {error}");
  }
}

/// Hold this guard before taking the manager and through the whole store
/// operation, so a new bench cannot start with a stale destination.
pub(crate) fn lock_stopped(action: &str) -> Result<impl Drop, Error> {
  let guard = bench();
  if guard.is_some() {
    return Err(Error::InvalidInput(format!(
      "Stop the skin test bench before {action}"
    )));
  }
  Ok(guard)
}

pub fn current() -> Option<SkinBench> {
  bench().as_ref().map(|bench| bench.state.clone())
}

#[cfg(test)]
mod tests {
  use super::*;

  fn pack(path: &Path, files: &[(&str, &[u8])]) {
    let tree = tempfile::tempdir().unwrap();
    for (name, bytes) in files {
      let file = tree.path().join(name);
      fs::create_dir_all(file.parent().unwrap()).unwrap();
      fs::write(file, bytes).unwrap();
    }
    vpkmanager::pack_directory(tree.path(), path).unwrap();
  }

  fn copy_of(store: &Path) -> PathBuf {
    bench_dir(store).join("files").join(COPY_NAME)
  }

  #[test]
  fn only_an_existing_absolute_vpk_is_followed() {
    let temp = tempfile::tempdir().unwrap();
    let vpk = temp.path().join("skin.vpk");
    pack(&vpk, &[("materials/a.vmat_c", b"a")]);
    fs::create_dir(temp.path().join("folder.vpk")).unwrap();
    fs::write(temp.path().join("skin.zip"), b"zip").unwrap();

    assert!(checked_source(vpk.to_str().unwrap()).is_ok());
    for refused in [
      "skin.vpk".to_string(),
      temp.path().join("missing.vpk").display().to_string(),
      temp.path().join("folder.vpk").display().to_string(),
      temp.path().join("skin.zip").display().to_string(),
    ] {
      assert!(checked_source(&refused).is_err(), "{refused}");
    }
  }

  #[test]
  fn a_rebuild_replaces_the_copy_and_names_its_hero() {
    let temp = tempfile::tempdir().unwrap();
    let (source, store) = (temp.path().join("skin.vpk"), temp.path().join("mods"));
    pack(&source, &[("materials/a.vmat_c", b"first")]);
    assert_eq!(copy_build(&source, &store).unwrap(), None);

    pack(
      &source,
      &[(
        "models/heroes_wip/haze/haze.vmdl_c",
        b"second build, longer",
      )],
    );
    assert_eq!(
      copy_build(&source, &store).unwrap().as_deref(),
      Some("Haze")
    );
    let copy = VpkArchive::open(&copy_of(&store)).unwrap();
    assert_eq!(
      copy
        .extract_entry("models/heroes_wip/haze/haze.vmdl_c")
        .unwrap(),
      b"second build, longer"
    );
    assert_eq!(fs::read_dir(bench_dir(&store)).unwrap().count(), 1);
  }

  #[test]
  fn a_broken_or_cut_short_rebuild_keeps_the_previous_copy() {
    let temp = tempfile::tempdir().unwrap();
    let (source, store) = (temp.path().join("skin.vpk"), temp.path().join("mods"));
    pack(&source, &[("materials/a.vmat_c", &[7; 4096])]);
    copy_build(&source, &store).unwrap();
    let good = fs::read(copy_of(&store)).unwrap();

    // Directory intact, payload missing: what a build tool leaves mid-write.
    fs::write(&source, &good[..good.len() - 2048]).unwrap();
    assert!(copy_build(&source, &store).is_err());
    fs::write(&source, b"not a vpk").unwrap();
    assert!(copy_build(&source, &store).is_err());

    assert_eq!(fs::read(copy_of(&store)).unwrap(), good);
    assert_eq!(fs::read_dir(bench_dir(&store)).unwrap().count(), 1);
  }

  #[test]
  fn a_duplicate_path_cannot_hide_a_truncated_entry() {
    let temp = tempfile::tempdir().unwrap();
    let source = temp.path().join("skin.vpk");
    pack(
      &source,
      &[
        ("materials/alpha.vmat_c", &[1; 4096]),
        ("materials/bravo.vmat_c", &[2; 4096]),
      ],
    );
    let mut bytes = fs::read(&source).unwrap();
    let second = bytes.windows(5).position(|name| name == b"bravo").unwrap();
    bytes[second..second + 5].copy_from_slice(b"ALPHA");
    bytes.truncate(bytes.len() - 2048);
    fs::write(&source, bytes).unwrap();
    assert!(complete_vpk_paths(&source).is_err());
  }

  #[test]
  fn a_locked_destination_retries_without_another_rebuild() {
    let temp = tempfile::tempdir().unwrap();
    let (source, store) = (temp.path().join("skin.vpk"), temp.path().join("mods"));
    pack(&source, &[("materials/a.vmat_c", b"first")]);
    let mut watch = RebuildWatch::new(stamp(&source));
    copy_build(&source, &store).unwrap();
    pack(&source, &[("materials/a.vmat_c", b"second build")]);

    let blocked = copy_of(&store);
    fs::remove_file(&blocked).unwrap();
    fs::create_dir(&blocked).unwrap();
    let now = Instant::now();
    let observed = stamp(&source);
    assert!(watch.poll(&source, &store, observed, now).is_none());
    assert!(matches!(
      watch.poll(&source, &store, observed, now),
      Some(Err(Error::Io(_)))
    ));
    fs::remove_dir(&blocked).unwrap();
    assert!(watch.poll(&source, &store, observed, now + POLL).is_none());
    let retry = now + RETRY_DELAY;
    watch
      .poll(&source, &store, observed, retry)
      .unwrap()
      .unwrap();
    assert_eq!(fs::read(blocked).unwrap(), fs::read(&source).unwrap());
    assert!(
      watch
        .poll(&source, &store, observed, retry + RETRY_DELAY)
        .is_none()
    );
  }

  #[test]
  fn a_leftover_copy_is_deleted_alone() {
    let temp = tempfile::tempdir().unwrap();
    let (source, store) = (temp.path().join("skin.vpk"), temp.path().join("mods"));
    pack(&source, &[("materials/a.vmat_c", b"a")]);
    fs::create_dir_all(store.join("local-1")).unwrap();
    copy_build(&source, &store).unwrap();

    remove_copy(&store).unwrap();
    assert!(!bench_dir(&store).exists());
    assert!(store.join("local-1").exists());
    assert!(source.exists());
    remove_copy(&store).unwrap();
  }
}
