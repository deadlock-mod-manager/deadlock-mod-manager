//! What DMM remembers about the overlays it wrote, beside the app's data.

use std::collections::BTreeMap;
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use serde::{Deserialize, Serialize};

use super::{SquadsOverlayMap, SquadsOverlayRefusal};
use crate::commands::mod_interchange::format::sha256_file;
use crate::errors::Error;

pub(super) const RECORD_FILE: &str = "squads-overlay.json";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct BuiltOverlay {
  pub(super) original_sha256: String,
  pub(super) fingerprint: String,
  pub(super) size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct CachedHash {
  pub(super) size: u64,
  pub(super) modified: SystemTime,
  pub(super) sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum BuildFailure {
  Refused(SquadsOverlayRefusal),
  Failed(String),
}

/// A build that was refused or failed, so the reception poll does not redo it
/// until a skin or the map changes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct FailedBuild {
  pub(super) fingerprint: String,
  pub(super) failure: BuildFailure,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct MapState {
  /// Every path of this map DMM has written, in any profile. A path stays
  /// after its file is removed (`None`), so an overlay brought back by an
  /// addons backup restore is still swept.
  #[serde(default)]
  pub(super) installed: BTreeMap<PathBuf, Option<BuiltOverlay>>,
  /// The overlay built at `pending_path` and not installed yet. Cleared by
  /// every removal.
  #[serde(default)]
  pub(super) pending: Option<BuiltOverlay>,
  /// Cleared by every removal.
  #[serde(default)]
  pub(super) last_failure: Option<FailedBuild>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(from = "RecordFile", into = "RecordFile")]
pub(super) struct Record {
  pub(super) maps: BTreeMap<SquadsOverlayMap, MapState>,
  /// Skin and original map hashes, reused while size and modification time
  /// match, so the reception poll does not rehash them each minute.
  pub(super) skin_hashes: BTreeMap<PathBuf, CachedHash>,
  /// The `g<N>` folder of the maps' hero portraits; the next one once the
  /// shown or hidden VPKs change, so the HUD does not show images it cached.
  pub(super) generation: u8,
  /// The `content_key` that `generation` was taken for.
  pub(super) generation_content: String,
}

/// The record as written. The sandbox's state has its own field: builds that
/// do not know that map read `maps` strictly and would set the whole record
/// aside, while they skip a field they do not know.
#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecordFile {
  #[serde(default)]
  maps: BTreeMap<SquadsOverlayMap, MapState>,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  sandbox: Option<MapState>,
  #[serde(default)]
  skin_hashes: BTreeMap<PathBuf, CachedHash>,
  #[serde(default)]
  generation: u8,
  #[serde(default)]
  generation_content: String,
}

impl From<RecordFile> for Record {
  fn from(file: RecordFile) -> Self {
    let mut maps = file.maps;
    if let Some(sandbox) = file.sandbox {
      maps.insert(SquadsOverlayMap::NewPlayerBasics, sandbox);
    }
    Self {
      maps,
      skin_hashes: file.skin_hashes,
      generation: file.generation,
      generation_content: file.generation_content,
    }
  }
}

impl From<Record> for RecordFile {
  fn from(mut record: Record) -> Self {
    let sandbox = record.maps.remove(&SquadsOverlayMap::NewPlayerBasics);
    Self {
      maps: record.maps,
      sandbox,
      skin_hashes: record.skin_hashes,
      generation: record.generation,
      generation_content: record.generation_content,
    }
  }
}

impl Record {
  /// An unparsable record is moved aside and a new one started: overlays are
  /// still found by their marker.
  pub(super) fn load(path: &Path) -> Result<Self, Error> {
    let bytes = match fs::read(path) {
      Ok(bytes) => bytes,
      Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Self::default()),
      Err(error) => return Err(error.into()),
    };
    serde_json::from_slice(&bytes).or_else(|error| {
      let mut corrupt = path.as_os_str().to_owned();
      corrupt.push(".corrupt");
      fs::rename(path, &corrupt)?;
      log::warn!(
        "The Squads hot swap record was unreadable ({error}); moved to {} and started anew",
        Path::new(&corrupt).display()
      );
      Ok(Self::default())
    })
  }

  pub(super) fn save(&self, path: &Path) -> Result<(), Error> {
    let parent = path
      .parent()
      .ok_or_else(|| Error::InvalidInput(format!("{} has no folder", path.display())))?;
    fs::create_dir_all(parent)?;
    let mut temp = tempfile::NamedTempFile::new_in(parent)?;
    let bytes = serde_json::to_vec_pretty(self)
      .map_err(|error| Error::InvalidInput(format!("Could not encode the record: {error}")))?;
    temp.write_all(&bytes)?;
    temp.as_file().sync_all()?;
    temp.persist(path).map_err(|error| error.error)?;
    Ok(())
  }

  pub(super) fn file_sha256(&mut self, path: &Path) -> Result<String, Error> {
    let metadata = fs::metadata(path)?;
    let (size, modified) = (metadata.len(), metadata.modified()?);
    if let Some(cached) = self.skin_hashes.get(path)
      && cached.size == size
      && cached.modified == modified
    {
      return Ok(cached.sha256.clone());
    }
    let sha256 = sha256_file(path)?;
    self.skin_hashes.insert(
      path.to_path_buf(),
      CachedHash {
        size,
        modified,
        sha256: sha256.clone(),
      },
    );
    Ok(sha256)
  }

  pub(super) fn map(&mut self, map: SquadsOverlayMap) -> &mut MapState {
    self.maps.entry(map).or_default()
  }

  /// Every recorded overlay path, with its map and the build last written there.
  pub(super) fn overlays(&self) -> Vec<(SquadsOverlayMap, PathBuf, Option<BuiltOverlay>)> {
    self
      .maps
      .iter()
      .flat_map(|(map, state)| {
        state
          .installed
          .iter()
          .map(|(path, built)| (*map, path.clone(), built.clone()))
      })
      .collect()
  }

  pub(super) fn is_recorded(&self, path: &Path) -> bool {
    self
      .maps
      .values()
      .any(|state| state.installed.contains_key(path))
  }

  pub(super) fn built(&self, map: SquadsOverlayMap, path: &Path) -> Option<&BuiltOverlay> {
    self.maps.get(&map)?.installed.get(path)?.as_ref()
  }
}
