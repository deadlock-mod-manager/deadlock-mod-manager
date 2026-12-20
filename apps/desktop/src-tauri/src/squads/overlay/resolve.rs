//! Where each skin's VPKs are, read the way `install_mod` would mount them.

use std::collections::BTreeSet;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use super::build::{self, BuildError};
use super::files::profile_addons;
use super::lifecycle::{blocking, mounted_game};
use super::{
  SquadsLaunchOnly, SquadsOverlayRefusal, SquadsOverlaySkin, SquadsSkinSource, SquadsSwappableSkin,
  Wanted,
};
use crate::commands::mod_folder_repair::untracked_files;
use crate::errors::Error;
use crate::mod_manager::ModManager;
use crate::mod_manager::file_tree::is_plain_vpk_name;
use crate::mod_manager::shard::{ProfileBase, ShardLocator};
use crate::mod_manager::vpk_manager::VpkManager;
use crate::mod_manager::vpk_manifest::ProfileVpkManifest;

/// The VPKs one overlay adds to its map.
#[derive(Debug, Default)]
pub(super) struct Resolved {
  /// One list per pick, each in mount order.
  pub(super) shown: Vec<Vec<PathBuf>>,
  /// The mounted VPKs whose cosmetic files the base game's hide.
  pub(super) hidden: Vec<PathBuf>,
}

/// A profile folder and its manifest, read once per overlay or query.
pub(super) struct SkinLookup<'a> {
  addons: &'a Path,
  store: &'a Path,
  base: ProfileBase,
  manifest: ProfileVpkManifest,
}

impl<'a> SkinLookup<'a> {
  pub(super) fn load(addons: &'a Path, store: &'a Path) -> Result<Self, Error> {
    Ok(Self {
      addons,
      store,
      base: ProfileBase::new(addons.to_path_buf())?,
      manifest: ProfileVpkManifest::load(addons)?,
    })
  }

  /// A skin's VPKs as `install_mod` would mount them, in mount order: the
  /// enabled files, else the prefixed copies in the profile, else the mod
  /// library's copies.
  fn resolve(&self, skin: &SquadsOverlaySkin) -> Result<(SquadsSkinSource, Vec<PathBuf>), Error> {
    ModManager::ensure_safe_mod_id(&skin.mod_id)?;
    if let Some(name) = skin.vpk_names.iter().find(|name| !is_plain_vpk_name(name)) {
      return Err(Error::InvalidInput(format!("Invalid VPK name: {name}")));
    }
    let unavailable = (SquadsSkinSource::Unavailable, Vec::new());
    let entry = self.manifest.mods.get(&skin.mod_id);
    if let Some(entry) = entry
      && entry.enabled
    {
      let mut paths = entry.file_paths(&self.base);
      let found = !paths.is_empty() && paths.iter().all(|path| path.is_file());
      // The lowest pak number mounts first (see `conflicts`).
      paths.sort_by_cached_key(|path| {
        let pak = path
          .file_name()
          .and_then(|name| name.to_str())
          .and_then(VpkManager::enabled_vpk_number);
        (pak.unwrap_or(u32::MAX), path.clone())
      });
      return Ok(if found {
        (SquadsSkinSource::Mounted, paths)
      } else {
        unavailable
      });
    }
    let mut paths = downloaded_vpks(self.addons, skin)?;
    if !paths.is_empty() {
      // `install_mod` enables them in file-tree order, which `vpk_names`
      // follows, else in the order they were disabled.
      let order: Vec<String> = if skin.vpk_names.is_empty() {
        entry
          .map(|entry| entry.disabled_vpks.clone())
          .unwrap_or_default()
      } else {
        let id = &skin.mod_id;
        skin
          .vpk_names
          .iter()
          .map(|name| format!("{id}_{name}"))
          .collect()
      };
      paths.sort_by_cached_key(|path| {
        let name = path.file_name().and_then(|name| name.to_str());
        let position = order
          .iter()
          .position(|wanted| Some(wanted.as_str()) == name);
        (position.unwrap_or(usize::MAX), path.clone())
      });
      return Ok((SquadsSkinSource::Profile, paths));
    }
    let library = self.store.join(&skin.mod_id);
    for folder in ["files", "extracted"] {
      let paths = library_vpks(&library.join(folder), &skin.vpk_names)?;
      if !paths.is_empty() {
        return Ok((SquadsSkinSource::Library, paths));
      }
    }
    Ok(unavailable)
  }

  /// Paks the game mounts that no manifest entry owns.
  fn untracked_paks(&self) -> Result<Vec<String>, Error> {
    Ok(
      untracked_files(&self.base, &self.manifest)?
        .into_iter()
        .filter(|name| {
          let file = name.rsplit('/').next().unwrap_or(name);
          VpkManager::enabled_vpk_number(&file.to_ascii_lowercase()).is_some()
        })
        .collect(),
    )
  }

  /// The files of the `hidden` mods the game mounted at launch; a mod it did
  /// not mount has nothing to hide.
  fn mounted(&self, hidden: &[String]) -> Result<Vec<PathBuf>, Error> {
    let mut paths = Vec::new();
    for mod_id in hidden {
      ModManager::ensure_safe_mod_id(mod_id)?;
      if let Some(entry) = self.manifest.mods.get(mod_id)
        && entry.enabled
      {
        paths.extend(
          entry
            .file_paths(&self.base)
            .into_iter()
            .filter(|path| path.is_file()),
        );
      }
    }
    Ok(paths)
  }
}

/// The shown and the hidden VPKs of `wanted`.
pub(super) fn resolve_skins(
  lookup: &SkinLookup,
  wanted: Wanted,
) -> Result<Result<Resolved, SquadsOverlayRefusal>, Error> {
  let mut shown = Vec::new();
  let mut seen = BTreeSet::new();
  for skin in wanted.skins {
    if !seen.insert(&skin.mod_id) {
      continue;
    }
    let (source, paths) = lookup.resolve(skin)?;
    if source == SquadsSkinSource::Unavailable {
      return Ok(Err(SquadsOverlayRefusal::MissingSkin {
        mod_id: skin.mod_id.clone(),
      }));
    }
    shown.push(paths);
  }
  // Picks never share a path, so their order only keeps the fingerprint stable.
  shown.sort();
  let mut hidden = lookup.mounted(wanted.hidden)?;
  hidden.sort();
  hidden.dedup();
  Ok(Ok(Resolved { shown, hidden }))
}

fn collect_vpks(dir: &Path, out: &mut Vec<PathBuf>) -> Result<(), Error> {
  let entries = match fs::read_dir(dir) {
    Ok(entries) => entries,
    Err(error) if error.kind() == ErrorKind::NotFound => return Ok(()),
    Err(error) => return Err(error.into()),
  };
  for entry in entries {
    let entry = entry?;
    // Links are not followed out of the library.
    let kind = entry.file_type()?;
    let path = entry.path();
    if kind.is_dir() {
      collect_vpks(&path, out)?;
    } else if kind.is_file()
      && path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("vpk"))
    {
      out.push(path);
    }
  }
  Ok(())
}

/// The VPKs of a library folder named `names`, each matching exactly one
/// file, or all of them when `names` is empty. Empty when a name matches none
/// or several.
///
/// shortcut: an archive holding two VPKs with the same file name gets
/// qualified names in its file tree, which match nothing here, so that pick is
/// unavailable until it is installed. Resolve through the download's file tree
/// if such skins turn up.
fn library_vpks(dir: &Path, names: &[String]) -> Result<Vec<PathBuf>, Error> {
  let mut found = Vec::new();
  collect_vpks(dir, &mut found)?;
  found.sort();
  if names.is_empty() {
    return Ok(found);
  }
  let mut picked = Vec::new();
  for name in names {
    let mut matches = found
      .iter()
      .filter(|path| path.file_name().and_then(|file| file.to_str()) == Some(name.as_str()));
    match (matches.next(), matches.next()) {
      (Some(path), None) => picked.push(path.clone()),
      _ => return Ok(Vec::new()),
    }
  }
  Ok(picked)
}

/// A downloaded, not yet installed mod's `<mod id>_<name>.vpk` files. Names
/// come from listing the folder; `vpk_names` only filters them.
fn downloaded_vpks(addons: &Path, skin: &SquadsOverlaySkin) -> Result<Vec<PathBuf>, Error> {
  let prefix = format!("{}_", skin.mod_id);
  let mut paths = Vec::new();
  for entry in fs::read_dir(addons)? {
    let entry = entry?;
    let name = entry.file_name();
    let Some(name) = name.to_str() else { continue };
    let Some(original) = name.strip_prefix(&prefix) else {
      continue;
    };
    let wanted = skin.vpk_names.is_empty() || skin.vpk_names.iter().any(|n| n == original);
    if wanted && name.to_ascii_lowercase().ends_with(".vpk") && entry.file_type()?.is_file() {
      paths.push(entry.path());
    }
  }
  if !skin.vpk_names.is_empty() && paths.len() != skin.vpk_names.len() {
    return Ok(Vec::new());
  }
  Ok(paths)
}

pub(super) fn swappable_skins(
  addons: &Path,
  store: &Path,
  skins: &[SquadsOverlaySkin],
) -> Result<Vec<SquadsSwappableSkin>, Error> {
  let lookup = SkinLookup::load(addons, store)?;
  skins
    .iter()
    .map(|skin| {
      Ok(SquadsSwappableSkin {
        mod_id: skin.mod_id.clone(),
        source: lookup.resolve(skin)?.0,
      })
    })
    .collect()
}

/// Where each skin of the profile the game mounted would be read from, as an
/// apply resolves it. `None` when the game did not mount a DMM profile.
pub(crate) async fn swappable_skins_in_running_game(
  skins: Vec<SquadsOverlaySkin>,
) -> Result<Option<Vec<SquadsSwappableSkin>>, Error> {
  let game = mounted_game()?;
  let Some(addons) = game
    .profile
    .and_then(|profile| profile_addons(&game.game_path, profile.as_deref()))
  else {
    return Ok(None);
  };
  blocking(move || swappable_skins(&addons, &game.store, &skins).map(Some)).await
}

/// What a swap to `skins`, hiding `hidden`, leaves until the game restarts, as
/// an apply would resolve them. `None` when the game did not mount a DMM
/// profile or a skin is not on disk.
pub(crate) async fn launch_only_in_running_game(
  skins: Vec<SquadsOverlaySkin>,
  hidden: Vec<String>,
  native_cards: bool,
) -> Result<Option<SquadsLaunchOnly>, Error> {
  let game = mounted_game()?;
  let Some(addons) = game
    .profile
    .and_then(|profile| profile_addons(&game.game_path, profile.as_deref()))
  else {
    return Ok(None);
  };
  blocking(move || {
    let wanted = Wanted {
      skins: &skins,
      hidden: &hidden,
      native_cards,
    };
    let lookup = SkinLookup::load(&addons, &game.store)?;
    let Ok(resolved) = resolve_skins(&lookup, wanted)? else {
      return Ok(None);
    };
    let found = match build::launch_only(&resolved, native_cards) {
      Ok(found) => found,
      Err(BuildError::Failed(error)) => return Err(error),
      Err(BuildError::Refused(_)) => return Ok(None),
    };
    let swapped = match build::heroes_in(resolved.shown.iter().flatten().chain(&resolved.hidden)) {
      Ok(heroes) => heroes,
      Err(BuildError::Failed(error)) => return Err(error),
      Err(BuildError::Refused(_)) => BTreeSet::new(),
    };
    let mut untracked = Vec::new();
    for name in lookup.untracked_paks()? {
      let pak = lookup.base.locator_path(&ShardLocator::parse(&name)?);
      match build::heroes_in([&pak]) {
        Ok(heroes) if !heroes.is_disjoint(&swapped) => untracked.push(name),
        Ok(_) | Err(BuildError::Refused(_)) => {}
        // Not DMM's file; one that does not read hides nothing else.
        Err(BuildError::Failed(error)) => log::warn!("Skipped untracked pak {name}: {error}"),
      }
    }
    Ok(Some(found.summary(untracked)))
  })
  .await
}
