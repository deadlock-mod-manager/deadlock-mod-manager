//! A process-wide cache of opened VPK archives.
//!
//! Opening `pak01_dir.vpk` costs ~550 ms: the 6 MB directory is read and its
//! ~1M entries are parsed into an index. Every Foundry command that touches the
//! base game paid that toll again, which on the paint tab meant paying it for
//! the coverage scan, then again for each apply. The live bridge reads the
//! game's top-bar layout through it too.
//!
//! The archives here are immutable once opened, so they are shared behind an
//! `Arc` rather than copied. The cache is keyed by path *and* the source file's
//! length and modification time, so a staged VPK that gets re-staged (the user
//! reloaded a mod that changed on disk) is reopened instead of served stale.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use source2_model::vpk_extract::VpkArchive;

use crate::errors::Error;
use crate::idle_release::IdleRelease;

/// Identity of a cached archive: where it is, plus what it looked like when it
/// was opened.
#[derive(PartialEq, Eq, Hash, Clone)]
struct ArchiveKey {
  path: PathBuf,
  overlay: Option<PathBuf>,
  len: u64,
  modified_nanos: u128,
  staged_revision: Option<String>,
}

/// Bounded so a long session that opens many skins cannot grow without limit.
/// A handful is plenty: in practice it is the base pak plus the loaded skin.
const MAX_CACHED_ARCHIVES: usize = 6;

type Cache = Mutex<Vec<(ArchiveKey, Arc<VpkArchive>)>>;

fn cache() -> &'static Cache {
  static CACHE: OnceLock<Cache> = OnceLock::new();
  CACHE.get_or_init(|| Mutex::new(Vec::new()))
}

/// Covers for library mods and the live bridge open the base pak too, and
/// nothing in the app marks the end of their work.
static IDLE: IdleRelease = IdleRelease::new(Duration::from_secs(120), release_idle_archives);

/// Bumped on every clear. An archive whose open started before that clear is
/// not put back into the cache when the parse finishes.
static CLEAR_GENERATION: AtomicU64 = AtomicU64::new(0);

fn key_for(path: &Path, overlay: Option<&Path>) -> Result<ArchiveKey, Error> {
  let metadata = std::fs::metadata(path)?;
  let modified_nanos = metadata
    .modified()
    .ok()
    .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
    .map(|since| since.as_nanos())
    .unwrap_or_default();
  Ok(ArchiveKey {
    path: path.to_path_buf(),
    overlay: overlay.map(Path::to_path_buf),
    len: metadata.len(),
    modified_nanos,
    staged_revision: std::fs::read_to_string(path.with_extension("stamp")).ok(),
  })
}

/// An opened archive, from the cache when its source is unchanged.
///
/// `overlay` is part of the identity, not a mutable property: an archive opened
/// with a workspace shadowing it answers differently from one without, so the
/// two are cached separately.
///
/// Note the overlay's *contents* are deliberately not part of the key. The
/// overlay is a directory of files the user is actively editing, and hashing it
/// on every call would cost more than it saves; callers that need to see fresh
/// edits (the preview decode) read through `VpkArchive`, which hits the
/// filesystem per entry and therefore always sees the current bytes.
pub(crate) fn open_archive(path: &Path, overlay: Option<&Path>) -> Result<Arc<VpkArchive>, Error> {
  let key = key_for(path, overlay)?;

  {
    let cached = cache()
      .lock()
      .map_err(|e| Error::InvalidInput(format!("archive cache poisoned: {e}")))?;
    if let Some((_, archive)) = cached.iter().find(|(cached_key, _)| *cached_key == key) {
      IDLE.touch();
      return Ok(Arc::clone(archive));
    }
  }

  // Opened outside the lock: parsing the base pak takes long enough that
  // holding the mutex would serialize every other command behind it.
  let generation = CLEAR_GENERATION.load(Ordering::SeqCst);
  // An idle release during the parse would keep the archive out of the cache.
  IDLE.touch();
  let archive = Arc::new(
    VpkArchive::open_with_overlay(path, overlay)
      .map_err(|e| Error::InvalidInput(format!("failed to open VPK {}: {e}", path.display())))?,
  );

  remember(key, Arc::clone(&archive), generation)?;
  Ok(archive)
}

/// Inserts `archive` unless a clear landed after `generation`.
fn remember(key: ArchiveKey, archive: Arc<VpkArchive>, generation: u64) -> Result<(), Error> {
  let mut cached = cache()
    .lock()
    .map_err(|e| Error::InvalidInput(format!("archive cache poisoned: {e}")))?;
  if CLEAR_GENERATION.load(Ordering::SeqCst) != generation {
    return Ok(());
  }
  // A concurrent caller may have inserted the same archive; either is fine, but
  // keep one entry per key.
  cached.retain(|(cached_key, _)| *cached_key != key);
  cached.push((key, archive));
  if cached.len() > MAX_CACHED_ARCHIVES {
    cached.remove(0);
  }
  IDLE.touch();
  Ok(())
}

/// Forget every cached archive. Called when a skin is unloaded: a parsed pak01
/// index is about 80 MB, which is not worth holding for something the user has
/// closed.
pub(crate) fn clear_archive_cache() {
  if let Ok(mut cached) = cache().lock() {
    clear(&mut cached);
  }
}

fn release_idle_archives() {
  if let Ok(mut cached) = cache().lock()
    && !IDLE.in_use()
  {
    clear(&mut cached);
  }
}

fn clear(cached: &mut Vec<(ArchiveKey, Arc<VpkArchive>)>) {
  cached.clear();
  CLEAR_GENERATION.fetch_add(1, Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
  use super::*;

  fn write_empty_vpk(path: &Path) {
    let mut bytes = 0x55aa1234u32.to_le_bytes().to_vec();
    bytes.extend_from_slice(&1u32.to_le_bytes());
    bytes.extend_from_slice(&1u32.to_le_bytes());
    bytes.push(0);
    std::fs::write(path, bytes).unwrap();
  }

  #[test]
  fn a_new_staging_revision_invalidates_an_equal_size_equal_time_archive() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("pak01_dir.vpk");
    write_empty_vpk(&path);
    std::fs::write(path.with_extension("stamp"), "game-revision-one").unwrap();
    let first = open_archive(&path, None).unwrap();
    assert!(Arc::ptr_eq(&first, &open_archive(&path, None).unwrap()));
    std::fs::write(path.with_extension("stamp"), "game-revision-two").unwrap();
    assert!(!Arc::ptr_eq(&first, &open_archive(&path, None).unwrap()));
  }

  #[test]
  fn an_archive_opened_before_a_clear_is_not_cached() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("pak01_dir.vpk");
    write_empty_vpk(&path);
    let key = key_for(&path, None).unwrap();
    let opened = Arc::new(VpkArchive::open_with_overlay(&path, None).unwrap());
    let stale = CLEAR_GENERATION.load(Ordering::SeqCst).wrapping_sub(1);
    remember(key, Arc::clone(&opened), stale).unwrap();
    let fetched = open_archive(&path, None).unwrap();
    assert!(!Arc::ptr_eq(&opened, &fetched));
  }
}
