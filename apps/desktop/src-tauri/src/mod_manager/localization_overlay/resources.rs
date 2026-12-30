use super::{LocalizationModInput, mod_file_damage, normalize_path};
use crate::errors::Error;
use crate::idle_release::IdleRelease;
use crate::mod_manager::vdata_history::VdataHistoryIndex;
use source2_model::{
  Source2Error,
  vpk_extract::{VpkArchive, normalize_resource_path},
};
use std::{
  cell::RefCell,
  collections::{BTreeMap, HashMap, HashSet, VecDeque},
  fs,
  path::{Path, PathBuf},
  sync::{Arc, Mutex, OnceLock},
  time::{Duration, SystemTime},
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Provider {
  pub archive: PathBuf,
  pub entry: String,
  pub mod_id: Option<String>,
  pub priority: usize,
}

type ResolvedResource = (Provider, Arc<Vec<u8>>);
type ModArchives = (BTreeMap<PathBuf, VpkArchive>, BTreeMap<String, Provider>);

/// Installed citadel/core archives, indexed once and shared by every snapshot
/// that analyses mods against the same game files.
pub(crate) struct GameIndex {
  directories: Vec<PathBuf>,
  top_level_entries: Option<Vec<HashSet<String>>>,
  dir_archives: Vec<Vec<(PathBuf, Arc<VpkArchive>)>>,
  archives: BTreeMap<PathBuf, Arc<VpkArchive>>,
  bytes: Mutex<GameBytes>,
  /// Kept here so a pass over many mods unpacks the shipped history once.
  shipped_history: OnceLock<Arc<VdataHistoryIndex>>,
}

#[derive(Clone, PartialEq, Eq)]
struct GameIndexStamp {
  citadel: PathBuf,
  archives: Vec<(PathBuf, u64, Option<SystemTime>)>,
  top_level: Vec<Vec<String>>,
}

impl GameIndexStamp {
  fn compute(citadel: &Path) -> Result<Self, Error> {
    let directories = [citadel.to_path_buf(), citadel.with_file_name("core")];
    let mut archives = Vec::new();
    let mut top_level = Vec::with_capacity(directories.len());
    for directory in &directories {
      let mut names = Vec::new();
      if directory.is_dir() {
        let mut paths = Vec::new();
        for entry in fs::read_dir(directory)? {
          let entry = entry?;
          if let Some(name) = entry.file_name().to_str() {
            let lower = name.to_ascii_lowercase();
            // An update can replace a data chunk without touching its directory file.
            if lower.ends_with(".vpk") {
              paths.push(entry.path());
            }
            names.push(lower);
          }
        }
        names.sort();
        paths.sort();
        for path in paths {
          let meta = fs::metadata(&path)?;
          archives.push((path, meta.len(), meta.modified().ok()));
        }
      }
      top_level.push(names);
    }
    Ok(Self {
      citadel: citadel.to_path_buf(),
      archives,
      top_level,
    })
  }
}

static GAME_INDEXES: Mutex<Vec<(GameIndexStamp, Arc<GameIndex>)>> = Mutex::new(Vec::new());
/// An index also keeps the base pak, the files read from it and the shipped
/// history in memory.
static INDEXES_IDLE: IdleRelease = IdleRelease::new(Duration::from_secs(120), || {
  if let Ok(mut indexes) = GAME_INDEXES.lock() {
    indexes.clear();
  }
});

impl GameIndex {
  fn new(citadel: &Path) -> Self {
    let directories = vec![citadel.to_path_buf(), citadel.with_file_name("core")];
    let dir_archives = vec![Vec::new(); directories.len()];
    Self {
      directories,
      top_level_entries: None,
      dir_archives,
      archives: BTreeMap::new(),
      bytes: Mutex::new(GameBytes::default()),
      shipped_history: OnceLock::new(),
    }
  }

  pub(crate) fn open(citadel: &Path) -> Result<Self, Error> {
    Self::open_excluding(citadel, &BTreeMap::new())
  }

  /// Returns a process-cached `Arc<GameIndex>` for `citadel` when the
  /// installed VPK files and top-level directory entries are unchanged,
  /// avoiding repeated ~100k-entry VPK directory parses across concurrent
  /// health checks, fix refreshes, reviews, and launches.
  pub(crate) fn open_cached(citadel: &Path) -> Result<Arc<Self>, Error> {
    // Tests run in parallel, so they would evict each other's installs.
    const MAX_CACHED_INSTALLS: usize = if cfg!(test) { 4096 } else { 2 };
    let stamp = GameIndexStamp::compute(citadel)?;
    if let Ok(guard) = GAME_INDEXES.lock()
      && let Some((_, existing)) = guard.iter().find(|(s, _)| *s == stamp)
    {
      INDEXES_IDLE.touch();
      return Ok(Arc::clone(existing));
    }
    let index = Arc::new(Self::open(citadel)?);
    if let Ok(mut guard) = GAME_INDEXES.lock() {
      guard.retain(|(s, _)| s.citadel != stamp.citadel);
      if guard.len() >= MAX_CACHED_INSTALLS {
        guard.remove(0);
      }
      guard.push((stamp, Arc::clone(&index)));
      INDEXES_IDLE.touch();
    }
    Ok(index)
  }

  fn open_excluding(
    citadel: &Path,
    mod_archives: &BTreeMap<PathBuf, VpkArchive>,
  ) -> Result<Self, Error> {
    let mut index = Self::new(citadel);
    let mut top_level_entries = vec![HashSet::new(); index.directories.len()];
    for (dir_idx, directory) in index.directories.iter().enumerate() {
      if !directory.is_dir() {
        continue;
      }
      let mut paths = Vec::new();
      for entry in fs::read_dir(directory)? {
        let entry = entry?;
        if let Some(name) = entry.file_name().to_str() {
          top_level_entries[dir_idx].insert(name.to_ascii_lowercase());
          if name.ends_with("_dir.vpk") {
            paths.push(entry.path());
          }
        }
      }
      paths.sort();
      for path in paths {
        if mod_archives.contains_key(&path) {
          continue;
        }
        let archive = crate::vpk_archive_cache::open_archive(&path, None).map_err(|error| {
          Error::ModInvalid(format!(
            "Failed to index game resources in {}: {error}",
            path.display()
          ))
        })?;
        index.dir_archives[dir_idx].push((path.clone(), Arc::clone(&archive)));
        index.archives.insert(path, archive);
      }
    }
    index.top_level_entries = Some(top_level_entries);
    Ok(index)
  }
}

// Shared across analyses of the same unchanged GameIndex. Mod bytes and loose
// game files, which can change without a new index, stay in their own snapshot.
const MAX_GAME_BYTES: usize = 96 * 1024 * 1024;
const MAX_GAME_ENTRIES: usize = 256;

#[derive(Default)]
struct GameBytes {
  map: HashMap<PathBuf, (Arc<Vec<u8>>, usize, u64)>,
  order: VecDeque<(PathBuf, u64)>,
  clock: u64,
  bytes: usize,
}

impl GameBytes {
  fn touch(&mut self, key: PathBuf) -> u64 {
    // Before the push: the map takes the new stamp only after this returns.
    if self.order.len() >= MAX_GAME_ENTRIES * 8 {
      self
        .order
        .retain(|(candidate, s)| self.map.get(candidate).is_some_and(|entry| entry.2 == *s));
    }
    self.clock = self.clock.wrapping_add(1);
    self.order.push_back((key, self.clock));
    self.clock
  }

  fn get(&mut self, key: &Path) -> Option<Arc<Vec<u8>>> {
    if !self.map.contains_key(key) {
      return None;
    }
    let stamp = self.touch(key.to_path_buf());
    let entry = self.map.get_mut(key)?;
    entry.2 = stamp;
    Some(Arc::clone(&entry.0))
  }

  fn insert(&mut self, key: PathBuf, bytes: Arc<Vec<u8>>) {
    let size = bytes.capacity();
    if size > MAX_GAME_BYTES || self.get(&key).is_some() {
      return;
    }
    while self.bytes + size > MAX_GAME_BYTES || self.map.len() >= MAX_GAME_ENTRIES {
      let Some((candidate, stamp)) = self.order.pop_front() else {
        break;
      };
      let is_live = self
        .map
        .get(&candidate)
        .is_some_and(|entry| entry.2 == stamp);
      if !is_live {
        continue;
      }
      if let Some((_, removed, _)) = self.map.remove(&candidate) {
        self.bytes -= removed;
      }
    }
    let stamp = self.touch(key.clone());
    self.bytes += size;
    self.map.insert(key, (bytes, size, stamp));
  }
}

/// Resources one check already read. A library can hold gigabytes of models, so
/// it starts over at the limit; a dropped file is read from its archive again.
#[derive(Default)]
struct SnapshotBytes {
  entries: BTreeMap<PathBuf, Arc<Vec<u8>>>,
  bytes: usize,
}

const MAX_SNAPSHOT_BYTES: usize = 128 * 1024 * 1024;

impl SnapshotBytes {
  fn insert(&mut self, key: PathBuf, bytes: Arc<Vec<u8>>) {
    let size = bytes.capacity();
    if self.bytes + size > MAX_SNAPSHOT_BYTES {
      self.entries.clear();
      self.bytes = 0;
    }
    if size <= MAX_SNAPSHOT_BYTES {
      self.bytes += size;
      self.entries.insert(key, bytes);
    }
  }
}

/// One ordered view of enabled addons and the installed citadel/core resources.
/// It deliberately excludes inactive profiles and unrelated workshop/map packages.
pub(super) struct ResourceSnapshot {
  game: Arc<GameIndex>,
  archives: BTreeMap<PathBuf, VpkArchive>,
  mods: BTreeMap<String, Provider>,
  bytes: RefCell<SnapshotBytes>,
  loose_exists: RefCell<HashMap<(usize, String), bool>>,
}

impl ResourceSnapshot {
  pub(super) fn console_log(&self) -> PathBuf {
    self.game.directories[0].join("console.log")
  }
  pub(super) fn open(citadel: &Path, mods: &[LocalizationModInput]) -> Result<Self, Error> {
    let (archives, providers) = open_mod_archives(mods)?;
    let game = if mods.is_empty() {
      Arc::new(GameIndex::new(citadel))
    } else {
      let cached = GameIndex::open_cached(citadel)?;
      if archives.keys().any(|path| cached.archives.contains_key(path)) {
        Arc::new(GameIndex::open_excluding(citadel, &archives)?)
      } else {
        cached
      }
    };
    Ok(Self {
      game,
      archives,
      mods: providers,
      bytes: RefCell::new(SnapshotBytes::default()),
      loose_exists: RefCell::new(HashMap::new()),
    })
  }

  pub(super) fn with_game(
    game: Arc<GameIndex>,
    mods: &[LocalizationModInput],
  ) -> Result<Self, Error> {
    let (archives, providers) = open_mod_archives(mods)?;
    Ok(Self {
      game,
      archives,
      mods: providers,
      bytes: RefCell::new(SnapshotBytes::default()),
      loose_exists: RefCell::new(HashMap::new()),
    })
  }

  pub(super) fn shipped_history(&self) -> &VdataHistoryIndex {
    self
      .game
      .shipped_history
      .get_or_init(VdataHistoryIndex::embedded)
  }

  pub(super) fn archive(&self, path: &Path) -> &VpkArchive {
    self
      .archives
      .get(path)
      .expect("enabled archives were indexed")
  }

  pub(super) fn mod_paths(&self) -> impl Iterator<Item = &String> {
    self.mods.keys()
  }

  pub(super) fn provider(&self, name: &str) -> Option<Provider> {
    let path = resource_path(name)?;
    self
      .mods
      .get(&path)
      .cloned()
      .or_else(|| self.game_provider(&path))
  }

  fn game_provider(&self, path: &str) -> Option<Provider> {
    let first_segment = path.split('/').next().unwrap_or("");
    for (dir_idx, directory) in self.game.directories.iter().enumerate() {
      let maybe_loose = self
        .game
        .top_level_entries
        .as_ref()
        .is_none_or(|entries| entries[dir_idx].contains(first_segment));
      if maybe_loose {
        let key = (dir_idx, path.to_string());
        let is_loose = {
          let mut cache = self.loose_exists.borrow_mut();
          *cache
            .entry(key)
            .or_insert_with(|| directory.join(path).is_file())
        };
        if is_loose {
          return Some(Provider {
            archive: directory.join(path),
            entry: String::new(),
            mod_id: None,
            priority: usize::MAX,
          });
        }
      }
      for (archive_path, archive) in &self.game.dir_archives[dir_idx] {
        if let Some(entry) = archive.entry_path(path) {
          return Some(Provider {
            archive: archive_path.clone(),
            entry: entry.to_owned(),
            mod_id: None,
            priority: usize::MAX,
          });
        }
      }
    }
    None
  }

  pub(super) fn has_game_resource(&self, name: &str) -> bool {
    resource_path(name).is_some_and(|path| self.game_provider(&path).is_some())
  }

  pub(super) fn game_bytes(&self, name: &str) -> Result<Option<Arc<Vec<u8>>>, Error> {
    let Some(path) = resource_path(name) else {
      return Ok(None);
    };
    self
      .game_provider(&path)
      .map(|provider| self.read(&provider))
      .transpose()
  }

  pub(super) fn resolve(&self, name: &str) -> Result<Option<ResolvedResource>, Error> {
    self
      .provider(name)
      .map(|provider| self.read(&provider).map(|bytes| (provider, bytes)))
      .transpose()
  }

  /// Why a mod's file can't be read in full, found without reading it. Game
  /// files are trusted.
  pub(super) fn damage(&self, provider: &Provider) -> Result<Option<Source2Error>, Error> {
    if provider.mod_id.is_none() {
      return Ok(None);
    }
    let check = self.archive(&provider.archive).check_entry(&provider.entry);
    Ok(mod_file_damage(check, &provider.archive, &provider.entry)?.err())
  }

  /// The dependency this mod would load on its own, using its own VPK order.
  pub(super) fn standalone_bytes(
    &self,
    input: &LocalizationModInput,
    path: &str,
  ) -> Result<Option<Arc<Vec<u8>>>, Error> {
    for archive in &input.vpks {
      if self.archive(archive).contains_entry(path) {
        return self
          .read(&Provider {
            archive: archive.clone(),
            entry: path.into(),
            mod_id: Some(input.mod_id.clone()),
            priority: 0,
          })
          .map(Some);
      }
    }
    self.game_bytes(path)
  }

  fn read(&self, provider: &Provider) -> Result<Arc<Vec<u8>>, Error> {
    let key = provider.archive.join(&provider.entry);
    if let Some(bytes) = self.bytes.borrow().entries.get(&key) {
      return Ok(Arc::clone(bytes));
    }
    let shared = provider.mod_id.is_none() && !provider.entry.is_empty();
    if shared
      && let Some(bytes) = self
        .game
        .bytes
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .get(&key)
    {
      self.bytes.borrow_mut().insert(key, Arc::clone(&bytes));
      return Ok(bytes);
    }
    let bytes = if provider.entry.is_empty() {
      fs::read(&provider.archive)?
    } else {
      self
        .archives
        .get(&provider.archive)
        .unwrap_or_else(|| self.game.archives[&provider.archive].as_ref())
        .extract_entry(&provider.entry)
        .map_err(|error| {
          Error::ModInvalid(format!(
            "Failed to read {}:{}: {error}",
            provider.archive.display(),
            provider.entry
          ))
        })?
    };
    let bytes = Arc::new(bytes);
    if shared {
      self
        .game
        .bytes
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .insert(key.clone(), Arc::clone(&bytes));
    }
    self.bytes.borrow_mut().insert(key, Arc::clone(&bytes));
    Ok(bytes)
  }
}

fn open_mod_archives(mods: &[LocalizationModInput]) -> Result<ModArchives, Error> {
  let mut archives = BTreeMap::new();
  let mut providers = BTreeMap::new();
  for (priority, input) in mods.iter().enumerate() {
    for path in &input.vpks {
      let archive = VpkArchive::open(path).map_err(|error| Error::ModInvalid(format!(
        "Could not read VPK {} for mod {}: {error}. Reinstall this mod or disable it before retrying compatibility review", path.display(), input.mod_id
      )))?;
      for entry in archive.entry_paths() {
        if normalize_resource_path(entry).is_none() {
          continue;
        }
        providers
          .entry(normalize_path(entry))
          .or_insert_with(|| Provider {
            archive: path.clone(),
            entry: entry.to_owned(),
            mod_id: Some(input.mod_id.clone()),
            priority,
          });
      }
      archives.insert(path.clone(), archive);
    }
  }
  Ok((archives, providers))
}

pub(super) fn resource_path(name: &str) -> Option<String> {
  let mut path = normalize_resource_path(name)?.to_ascii_lowercase();
  if path.contains('#') {
    return None;
  }
  if !path.ends_with("_c") && !path.ends_with(".txt") {
    path.push_str("_c");
  }
  Some(path)
}

#[cfg(test)]
pub(super) mod tests {
  use super::*;

  pub(in crate::mod_manager::localization_overlay) fn pack(
    root: &Path,
    name: &str,
    entries: &[(&str, &[u8])],
  ) -> PathBuf {
    let source = root.join(format!("{name}-source"));
    for (entry, bytes) in entries {
      let path = source.join(entry);
      fs::create_dir_all(path.parent().unwrap()).unwrap();
      fs::write(path, bytes).unwrap();
    }
    let path = root.join(format!("{name}_dir.vpk"));
    super::super::pack_directory(&source, &path).unwrap();
    path
  }

  pub(in crate::mod_manager::localization_overlay) fn cut_last_byte(vpk: &Path) {
    let file = fs::OpenOptions::new().write(true).open(vpk).unwrap();
    file.set_len(file.metadata().unwrap().len() - 1).unwrap();
  }

  #[test]
  fn ordered_providers_share_bytes_and_keep_mods_out_of_vanilla() {
    let temp = tempfile::tempdir().unwrap();
    let citadel = temp.path().join("citadel");
    let core = temp.path().join("core");
    fs::create_dir_all(&citadel).unwrap();
    fs::create_dir_all(&core).unwrap();
    let path = "scripts/table.vdata_c";
    pack(
      &core,
      "pak01",
      &[(path, b"core"), ("scripts/core.vdata_c", b"core-only")],
    );
    pack(&citadel, "pak01", &[(path, b"citadel")]);
    let first = pack(
      &citadel,
      "first",
      &[(path, b"first"), ("scripts/custom.vdata_c", b"custom")],
    );
    let second = pack(&citadel, "second", &[(path, b"second")]);
    let mods = [
      LocalizationModInput {
        mod_id: "first".into(),
        vpks: vec![first],
      },
      LocalizationModInput {
        mod_id: "second".into(),
        vpks: vec![second],
      },
    ];
    let snapshot = ResourceSnapshot::open(&citadel, &mods).unwrap();
    let (provider, bytes) = snapshot.resolve("SCRIPTS\\TABLE.vdata").unwrap().unwrap();
    assert_eq!(provider.mod_id.as_deref(), Some("first"));
    assert_eq!(bytes.as_slice(), b"first");
    assert!(Arc::ptr_eq(
      &bytes,
      &snapshot.resolve(path).unwrap().unwrap().1
    ));
    assert_eq!(
      snapshot.game_bytes(path).unwrap().unwrap().as_slice(),
      b"citadel"
    );
    assert_eq!(
      snapshot
        .game_bytes("scripts/core.vdata")
        .unwrap()
        .unwrap()
        .as_slice(),
      b"core-only"
    );
    assert!(
      snapshot
        .game_bytes("scripts/custom.vdata")
        .unwrap()
        .is_none()
    );
    fs::create_dir_all(citadel.join("scripts")).unwrap();
    fs::write(citadel.join(path), b"loose").unwrap();
    assert_eq!(
      ResourceSnapshot::open(&citadel, &mods)
        .unwrap()
        .game_bytes(path)
        .unwrap()
        .unwrap()
        .as_slice(),
      b"loose"
    );
  }

  #[test]
  fn packed_game_bytes_are_shared_across_checks_but_loose_edits_are_read_again() {
    let temp = tempfile::tempdir().unwrap();
    let citadel = temp.path().join("citadel");
    let (packed, loose) = ("scripts/packed.vdata_c", "scripts/loose.vdata_c");
    fs::create_dir_all(citadel.join("scripts")).unwrap();
    pack(&citadel, "pak01", &[(packed, b"packed")]);
    fs::write(citadel.join(loose), b"before").unwrap();
    fs::write(citadel.join("pak01_000.vpk"), b"chunk").unwrap();
    let open =
      || ResourceSnapshot::with_game(GameIndex::open_cached(&citadel).unwrap(), &[]).unwrap();
    let first = open();
    let bytes = first.game_bytes(packed).unwrap().unwrap();
    assert_eq!(
      first.game_bytes(loose).unwrap().unwrap().as_slice(),
      b"before"
    );
    fs::write(citadel.join(loose), b"after!").unwrap();
    let second = open();
    assert!(Arc::ptr_eq(&first.game, &second.game));
    assert!(Arc::ptr_eq(
      &bytes,
      &second.game_bytes(packed).unwrap().unwrap()
    ));
    assert_eq!(
      second.game_bytes(loose).unwrap().unwrap().as_slice(),
      b"after!"
    );
    fs::write(citadel.join("pak01_000.vpk"), b"new chunk").unwrap();
    assert!(!Arc::ptr_eq(&second.game, &open().game));
  }

  #[test]
  fn a_file_read_often_enough_to_compact_the_queue_can_still_be_evicted() {
    let mut cache = GameBytes::default();
    cache.insert("hot".into(), Arc::new(vec![1]));
    for _ in 0..MAX_GAME_ENTRIES * 8 {
      cache.get(Path::new("hot")).unwrap();
    }
    for index in 0..MAX_GAME_ENTRIES {
      cache.insert(index.to_string().into(), Arc::new(vec![1]));
    }
    assert!(cache.get(Path::new("hot")).is_none());
  }

  #[test]
  fn game_cache_evicts_old_entries_and_rejects_oversized_files() {
    let mut cache = GameBytes::default();
    for index in 0..MAX_GAME_ENTRIES {
      cache.insert(index.to_string().into(), Arc::new(vec![1]));
    }
    cache.get(Path::new("0")).unwrap();
    cache.insert("new".into(), Arc::new(vec![2]));
    assert!(cache.get(Path::new("1")).is_none());
    assert!(cache.get(Path::new("0")).is_some());
    cache.insert("oversized".into(), Arc::new(vec![0; MAX_GAME_BYTES + 1]));
    assert!(cache.get(Path::new("oversized")).is_none());
    assert!(cache.bytes <= MAX_GAME_BYTES);
    for index in 0..4 {
      cache.insert(
        format!("large-{index}").into(),
        Arc::new(vec![0; MAX_GAME_BYTES / 2]),
      );
    }
    assert!(cache.get(Path::new("large-0")).is_none());
    assert_eq!(cache.map.len(), 2);
    assert_eq!(cache.bytes, MAX_GAME_BYTES);
  }

  #[test]
  fn a_snapshot_never_holds_more_than_its_limit() {
    let mut read = SnapshotBytes::default();
    let held = |read: &SnapshotBytes| -> usize { read.entries.values().map(|b| b.capacity()).sum() };
    for index in 0..5 {
      read.insert(
        index.to_string().into(),
        Arc::new(vec![0; MAX_SNAPSHOT_BYTES / 2]),
      );
      assert!(held(&read) <= MAX_SNAPSHOT_BYTES);
    }
    assert!(read.entries.contains_key(Path::new("4")));
    read.insert(
      "oversized".into(),
      Arc::new(vec![0; MAX_SNAPSHOT_BYTES + 1]),
    );
    assert_eq!(held(&read), 0);
  }

  #[test]
  fn resource_names_cannot_escape_the_snapshot() {
    for path in [
      "",
      "../secret",
      "/tmp/file",
      "models/../secret",
      "models//file",
      "C:\\file",
      "models/./file",
      "#external",
    ] {
      assert!(resource_path(path).is_none(), "{path}");
    }
    assert_eq!(
      resource_path("MODELS\\hero.vmdl"),
      Some("models/hero.vmdl_c".into())
    );
  }
}
