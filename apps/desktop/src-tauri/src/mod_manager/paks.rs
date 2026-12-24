//! Clean-up and checks for the VPKs of a downloaded mod.
//!
//! DMM renames and moves every VPK on its own, so each one it installs has to
//! work as a single file. Archives don't always hold them that way: a zip made
//! on a Mac carries a `._` twin of every file, and a large VPK can come split
//! into a directory (`pak01_dir.vpk`) and numbered parts (`pak01_000.vpk`).

use crate::errors::Error;
use crate::mod_manager::atomic_file;
use crate::mod_manager::file_permissions::clear_read_only;
use crate::mod_manager::file_tree::{
  ModFile, ModFileTree, relative_path, source_file_name, variant_vpk_name,
};
use crate::mod_manager::fs_retry::retry_file_operation;
use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use vpk_parser::{VpkError, VpkLayout, is_part_of, part_index};

const MAC_FOLDER: &str = "__MACOSX";

/// Whether `path`, relative to the mod's folder, is metadata macOS added.
pub(crate) fn is_mac_file(path: &Path) -> bool {
  path
    .file_name()
    .is_some_and(|name| name.to_string_lossy().starts_with("._"))
    || path
      .parent()
      .is_some_and(|folders| folders.iter().any(|folder| folder == MAC_FOLDER))
}

/// `path` under the name the parser gives a part, `None` if it isn't named as
/// one. DMM qualifies the names of variants: `pak01_000-red.vpk` belongs to
/// `pak01-red_dir.vpk`.
fn as_part(path: &Path) -> Option<PathBuf> {
  let (base, rest) = path.file_stem()?.to_str()?.rsplit_once('_')?;
  let part = match rest.split_once('-') {
    Some((number, qualifier)) => path.with_file_name(format!("{base}-{qualifier}_{number}.vpk")),
    None => path.to_path_buf(),
  };
  part_index(&part).is_some().then_some(part)
}

/// Whether a saved name is of a file `tidy` took out of the archive that `paks`
/// are from. A part can have kept its plain name where its pak needed a
/// qualified one, so every name of a pak counts.
pub(crate) fn is_tidied_away(name: &str, paks: &[ModFile]) -> bool {
  let path = Path::new(name);
  is_mac_file(path)
    || as_part(path).is_some_and(|part| {
      paks.iter().any(|pak| {
        [source_file_name(pak), &pak.name, &variant_vpk_name(pak)]
          .into_iter()
          .any(|pak| is_part_of(&part, Path::new(pak)))
      })
    })
}

/// Deletes the Mac files in a mod's folder and joins each split VPK into one
/// file. A VPK that can't be joined stays as it is: `ensure_complete` refuses
/// it once it is picked, and until then it doesn't hold back the others.
pub(crate) fn tidy(dir: &Path) -> Result<(), Error> {
  let mut paks = Vec::new();
  let mut has_parts = false;
  for entry in fs::read_dir(dir)? {
    let entry = entry?;
    let path = entry.path();
    if entry.file_type()?.is_dir() {
      if entry.file_name() == MAC_FOLDER {
        remove(&path, fs::remove_dir_all)?;
      } else {
        tidy(&path)?;
      }
    } else if is_mac_file(Path::new(&entry.file_name())) {
      remove(&path, fs::remove_file)?;
    } else {
      has_parts |= part_index(&path).is_some();
      if path.extension().is_some_and(|ext| ext == "vpk") {
        paks.push(path);
      }
    }
  }
  if has_parts {
    join_split_paks(paks)?;
  }
  Ok(())
}

fn join_split_paks(paks: Vec<PathBuf>) -> Result<(), Error> {
  let mut complete = Vec::new();
  let mut raw = Vec::new();
  let mut unneeded = BTreeSet::new();
  for pak in paks {
    let layout = match VpkLayout::open(&pak) {
      Ok(layout) => layout,
      Err(VpkError::InvalidSignature { .. } | VpkError::BufferTooSmall { .. }) => {
        raw.push(pak);
        continue;
      }
      Err(error) => {
        log::warn!("Leaving {} as it is: {error}", pak.display());
        continue;
      }
    };
    if layout.parts().next().is_some() {
      if let Err(error) = layout.joined_length() {
        log::warn!("Leaving {} in parts: {error}", pak.display());
        continue;
      }
      // Files from a RAR can be read-only, and Windows doesn't replace those.
      clear_read_only(&pak)?;
      atomic_file::create(&pak, |file| layout.write_joined(file).map_err(Error::Io))?;
      log::info!("Joined the parts of {}", pak.display());
      unneeded.extend(layout.parts().map(Path::to_path_buf));
    }
    complete.push(pak);
  }
  // A raw part whose directory works without it was joined by an attempt that
  // couldn't remove it, or left in the archive by its author.
  unneeded.extend(
    raw
      .into_iter()
      .filter(|part| complete.iter().any(|pak| is_part_of(part, pak))),
  );
  // Only now, since two directories can share a part.
  for part in unneeded {
    log::info!("Removing part {}, which no VPK needs", part.display());
    remove(&part, fs::remove_file)?;
  }
  Ok(())
}

/// A virus scanner can hold a file for a moment after its extraction.
fn remove<'a>(path: &'a Path, run: fn(&'a Path) -> io::Result<()>) -> io::Result<()> {
  retry_file_operation("remove", &path.display().to_string(), || run(path))
}

/// Refuses VPKs that wouldn't work as the single files DMM installs. Call it
/// for every VPK of an install before placing the first.
pub(crate) fn ensure_complete<P: AsRef<Path>>(paks: &[P]) -> Result<(), Error> {
  let mut paks: Vec<&Path> = paks.iter().map(AsRef::as_ref).collect();
  // Leftover parts fail as damaged files, while their directory can say what
  // it lacks.
  paks.sort_by_key(|pak| part_index(pak).is_some());
  for pak in paks {
    let name = pak.file_name().unwrap_or_default().to_string_lossy();
    let reason = match VpkLayout::open(pak) {
      Ok(layout) if layout.parts().next().is_none() => continue,
      Ok(_) => {
        format!("{name} is split into several files. Use a version packed as one file.")
      }
      Err(VpkError::Io(error)) => return Err(Error::io_context("read", pak, error)),
      Err(VpkError::MissingPart { part }) => format!(
        "{name} needs {part}, which is missing. Add all of the mod's files together, or pick another file."
      ),
      Err(VpkError::DataCutShort { file, .. }) => {
        format!("{file} is incomplete. Download the mod again, or pick another file.")
      }
      Err(error) => {
        log::warn!("Cannot read {}: {error}", pak.display());
        format!("{name} is damaged. Download the mod again, or pick another file.")
      }
    };
    return Err(Error::ModInvalid(reason));
  }
  Ok(())
}

/// `tree` without what `tidy` takes out of a mod. Selections saved by older
/// versions, or shared in a profile, still list Mac files and the parts of a
/// split VPK, and give the VPK the size it had before its parts were joined.
/// `size_of` is a file's size in the mod as it is now, `None` if it's gone.
pub(crate) fn tidy_selection(
  tree: &ModFileTree,
  size_of: impl Fn(&ModFile) -> Option<u64>,
) -> ModFileTree {
  let key = |file: &ModFile| {
    (
      file.archive_name.clone(),
      PathBuf::from(relative_path(file)),
    )
  };
  let joined_into = |file: &ModFile| {
    let (archive, path) = key(file);
    let part = as_part(&path)?;
    if size_of(file).is_some() {
      return None;
    }
    let pak = tree.files.iter().find(|file| {
      let (pak_archive, pak) = key(file);
      pak_archive == archive && is_part_of(&part, &pak)
    })?;
    Some((key(pak), size_of(pak)?))
  };

  let mut joined = HashMap::new();
  let mut files = Vec::new();
  for file in &tree.files {
    if is_mac_file(&key(file).1) {
      continue;
    }
    match joined_into(file) {
      Some((pak, size)) => {
        joined.insert(pak, size);
      }
      None => files.push(file.clone()),
    }
  }
  for file in &mut files {
    if let Some(size) = joined.get(&key(file)) {
      file.size = *size;
    }
  }
  ModFileTree {
    total_files: files.len(),
    has_multiple_files: files.len() > 1,
    files,
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn saved_names_of_mac_files_and_joined_parts_are_known_as_tidied_away() {
    let paks = ["Red/pak01_dir.vpk", "Blue/pak01_dir.vpk", "Skin_DIR.vpk"].map(|path| ModFile {
      name: String::new(),
      path: path.to_string(),
      size: 0,
      is_selected: true,
      archive_name: "mod.zip".to_string(),
    });
    let paks = ModFileTree::from_extracted(paks.to_vec()).files;
    for (name, expected) in [
      ("._pak01-mod-red_dir.vpk", true),
      ("pak01_000-mod-red.vpk", true),
      ("pak01_000.vpk", true),
      ("skin_001.vpk", true),
      ("pak01_000-mod-green.vpk", false),
      ("pak01-mod-green_dir.vpk", false),
    ] {
      assert_eq!(is_tidied_away(name, &paks), expected, "{name}");
    }
  }
}

/// Tiny VPKs for this crate's tests.
#[cfg(test)]
pub(crate) mod test_paks {
  /// A VPK with one file, `data.txt`.
  pub(crate) fn pak(contents: &[u8]) -> Vec<u8> {
    [&directory(contents, 0x7fff), contents].concat()
  }

  /// The same VPK with its data in a `_000.vpk` part, which is `contents` as is.
  pub(crate) fn split_pak(contents: &[u8]) -> Vec<u8> {
    directory(contents, 0)
  }

  fn directory(contents: &[u8], archive_index: u16) -> Vec<u8> {
    let mut tree = b"txt\0 \0data\0".to_vec();
    tree.extend_from_slice(&[0; 6]);
    tree.extend_from_slice(&archive_index.to_le_bytes());
    tree.extend_from_slice(&0u32.to_le_bytes());
    tree.extend_from_slice(&(contents.len() as u32).to_le_bytes());
    tree.extend_from_slice(&0xffffu16.to_le_bytes());
    tree.extend_from_slice(b"\0\0\0");
    let mut vpk = 0x55aa1234u32.to_le_bytes().to_vec();
    vpk.extend_from_slice(&1u32.to_le_bytes());
    vpk.extend_from_slice(&(tree.len() as u32).to_le_bytes());
    vpk.extend_from_slice(&tree);
    vpk
  }
}
