//! Free disk space for the copies a build and its install keep at once.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use super::SquadsOverlayRefusal;

/// The volume a path is on, named by its mount point.
pub(super) struct Volume {
  pub mount: PathBuf,
  pub available: u64,
}

/// Finds the volume of a path; `None` when it cannot tell.
pub(super) type SpaceProbe<'a> = &'a dyn Fn(&Path) -> Option<Volume>;

/// The nearest existing folder, resolved through links and junctions so the
/// mount point that matches is the one the bytes land on.
fn resolved(path: &Path) -> Option<PathBuf> {
  let existing = path.ancestors().find(|dir| dir.exists())?;
  let canonical = existing.canonicalize().ok()?;
  // `canonicalize` gives `\\?\C:\...`; mount points are `C:\`.
  let text = canonical.to_str()?;
  Some(match text.strip_prefix(r"\\?\") {
    Some(rest) if rest.as_bytes().get(1) == Some(&b':') => PathBuf::from(rest),
    _ => canonical,
  })
}

pub(super) fn disk_volume(path: &Path) -> Option<Volume> {
  let path = resolved(path)?;
  let disks = sysinfo::Disks::new_with_refreshed_list();
  disks
    .list()
    .iter()
    .filter(|disk| path.starts_with(disk.mount_point()))
    .max_by_key(|disk| disk.mount_point().as_os_str().len())
    .map(|disk| Volume {
      mount: disk.mount_point().to_path_buf(),
      available: disk.available_space(),
    })
}

/// Refuses when a volume lacks the bytes `needs` puts on it; paths on one
/// volume add up. A volume the probe cannot find is not checked.
pub(super) fn check(probe: SpaceProbe, needs: &[(&Path, u64)]) -> Option<SquadsOverlayRefusal> {
  let mut volumes: BTreeMap<PathBuf, (u64, u64)> = BTreeMap::new();
  for (path, bytes) in needs {
    let Some(volume) = probe(path) else {
      log::warn!("Could not tell the free space where a Squads overlay goes; not checked");
      continue;
    };
    volumes
      .entry(volume.mount)
      .or_insert((0, volume.available))
      .0 += bytes;
  }
  volumes
    .into_values()
    .find(|(needed, available)| needed > available)
    .map(|(needed, available)| {
      log::warn!("Squads overlay needs {needed} bytes free but the volume has {available}");
      SquadsOverlayRefusal::LowDiskSpace { needed, available }
    })
}

#[cfg(test)]
mod tests {
  use super::*;

  fn volumes(path: &Path) -> Option<Volume> {
    let (mount, available) = if path.starts_with("/work") {
      ("/work", 300)
    } else if path.starts_with("/game") {
      ("/game", 100)
    } else {
      return None;
    };
    Some(Volume {
      mount: PathBuf::from(mount),
      available,
    })
  }

  #[test]
  fn paths_on_one_volume_add_up() {
    let check = |needs: &[(&Path, u64)]| check(&volumes, needs);
    assert_eq!(
      check(&[(Path::new("/work/a"), 200), (Path::new("/game/b"), 100)]),
      None
    );
    assert_eq!(
      check(&[(Path::new("/work/a"), 200), (Path::new("/work/b"), 101)]),
      Some(SquadsOverlayRefusal::LowDiskSpace {
        needed: 301,
        available: 300
      })
    );
    assert_eq!(check(&[(Path::new("/elsewhere"), u64::MAX)]), None);
  }

  #[test]
  fn finds_the_volume_of_a_folder_not_created_yet() {
    let temp = tempfile::tempdir().unwrap();
    let volume = disk_volume(&temp.path().join("not").join("yet")).unwrap();
    assert!(resolved(temp.path()).unwrap().starts_with(&volume.mount));
  }
}
