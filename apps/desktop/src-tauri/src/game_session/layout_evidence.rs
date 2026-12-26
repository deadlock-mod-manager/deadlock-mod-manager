//! Proves that a mod's HUD file is what stopped the game, by comparing it with
//! the file the installed game ships at the same path.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::LazyLock;

use dmp_parser::DmpParsingError;
use regex::Regex;
use source2_model::vpk_extract::VpkArchive;
use vpkmanager::source2::resource::Resource;

use super::attribution::resource_paths;
use super::types::CrashEvidence;
use crate::mod_manager::localization_overlay::{layout_includes, panel_ids, panel_types};
use crate::vpk_archive_cache::open_archive;

static FAILURE: LazyLock<Regex> = LazyLock::new(|| {
  Regex::new(r"Unable to (?:find child '(?<panel>[^']+)' in|load) layout file '(?<layout>[^']+)'")
    .unwrap()
});

/// A fatal error over a HUD layout the game can't run without.
pub(super) struct LayoutFailure {
  /// Compiled VPK path, e.g. `panorama/layout/hud.vxml_c`.
  pub layout: String,
  /// The panel the engine looked for; `None` when the layout didn't load.
  pub missing_panel: Option<String>,
}

impl LayoutFailure {
  pub fn parse(abort_message: &str) -> Option<Self> {
    let found = FAILURE.captures(abort_message)?;
    Some(Self {
      layout: resource_paths(&found["layout"]).pop()?,
      missing_panel: found.name("panel").map(|panel| panel.as_str().to_string()),
    })
  }
}

/// `None` unless the mod's layout has a fault the game's own version doesn't.
pub(super) fn find(
  game_path: &Path,
  mod_vpk: &Path,
  failure: &LayoutFailure,
  parsing_errors: &[DmpParsingError],
  no_mod_provides: impl Fn(&str) -> bool,
) -> Option<CrashEvidence> {
  let game_layout = game_file(game_path, &failure.layout)?;
  let layout = VpkArchive::open_in_place(mod_vpk)
    .ok()?
    .extract_entry(&failure.layout)
    .ok()?;

  if let Some(panel) = &failure.missing_panel {
    let is_missing =
      panel_ids(&game_layout).ok()?.contains(panel) && !panel_ids(&layout).ok()?.contains(panel);
    return is_missing.then(|| CrashEvidence::MissingPanel {
      panel: panel.clone(),
    });
  }

  if let Some(panel_type) = rejected_panel_type(&failure.layout, parsing_errors) {
    let is_introduced = panel_types(&layout).ok()?.contains(&panel_type)
      && !panel_types(&game_layout).ok()?.contains(&panel_type);
    return is_introduced.then_some(CrashEvidence::UnknownPanelType { panel_type });
  }
  let game_includes = layout_includes(&game_layout).ok()?;
  let Ok(includes) = layout_includes(&layout) else {
    return Some(CrashEvidence::Unreadable);
  };
  includes
    .difference(&game_includes)
    .find(|include| !game_provides(game_path, include) && no_mod_provides(include))
    .map(|path| CrashEvidence::MissingInclude { path: path.clone() })
}

pub(super) fn game_includes(game_path: &Path, layout: &str) -> Option<BTreeSet<String>> {
  layout_includes(&game_file(game_path, layout)?).ok()
}

/// Whether the VPK's copy can't be read while the game's own copy can.
pub(super) fn is_unreadable(game_path: &Path, vpk: &Path, resource: &str) -> bool {
  VpkArchive::open_in_place(vpk)
    .and_then(|archive| archive.extract_entry(resource))
    .is_ok_and(|bytes| Resource::parse(&bytes).is_err())
    && game_file(game_path, resource).is_some_and(|bytes| Resource::parse(&bytes).is_ok())
}

fn rejected_panel_type(layout: &str, parsing_errors: &[DmpParsingError]) -> Option<String> {
  parsing_errors
    .iter()
    .filter(|error| {
      resource_paths(&error.file)
        .iter()
        .any(|path| path == layout)
    })
    .find_map(|error| error.message.strip_prefix("Unrecognized panel type:"))
    .map(|panel_type| panel_type.trim().to_string())
}

fn game_directories(game_path: &Path) -> [PathBuf; 2] {
  ["citadel", "core"].map(|name| game_path.join("game").join(name))
}

fn game_file(game_path: &Path, resource: &str) -> Option<Vec<u8>> {
  game_directories(game_path).iter().find_map(|directory| {
    open_archive(&directory.join("pak01_dir.vpk"), None)
      .ok()?
      .extract_entry(resource)
      .ok()
  })
}

/// An archive that can't be opened counts as providing the file, so a missing
/// include is never claimed without having looked.
fn game_provides(game_path: &Path, resource: &str) -> bool {
  game_directories(game_path).iter().any(|directory| {
    directory.join(resource).is_file()
      || open_archive(&directory.join("pak01_dir.vpk"), None)
        .map_or(true, |archive| archive.contains_entry(resource))
  })
}
