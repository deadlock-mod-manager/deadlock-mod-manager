use super::fingerprint::{addon_path_fingerprint, paths_before_addons};
use super::layout_evidence::{self, LayoutFailure};
use super::types::{ClientModRef, CrashEvidence, CrashSuspect, SessionFingerprint};
use crate::mod_manager::perf_config;
use crate::mod_manager::vpk_manager::VpkManager;
use crate::mod_manager::vpk_manifest::ProfileVpkManifest;
use dmp_parser::DmpParsingError;
use regex::Regex;
use std::path::{Component, Path, PathBuf};
use std::sync::LazyLock;
use vpk_parser::VpkParser;

static RESOURCE: LazyLock<Regex> = LazyLock::new(|| {
  Regex::new(r"(?i)\b(?:panorama|scripts|models|materials|particles|soundevents|sounds)/[a-z0-9_./-]+\.(?:vxml_c|vcss_c|vdata_c|vdata|vmdl_c|vmat_c|vpcf_c|vsnd_c)\b").unwrap()
});

static PANORAMA_SOURCE: LazyLock<Regex> = LazyLock::new(|| {
  Regex::new(r"(?:file://\{resources\}|panorama)/([a-z0-9_./-]+)\.(xml|css)\b").unwrap()
});

/// An addon VPK the game names itself, as `citadel/addons…` folder and pak
/// number. A corrupt directory is reported without its `_dir` suffix.
static ADDON_VPK: LazyLock<Regex> = LazyLock::new(|| {
  Regex::new(
    r"(?i)/(?<folder>citadel/addons\d*(?:/[^/'\x22]+)?)/(?<pak>pak\d+)(?:_dir|_\d{3})?\.vpk\b",
  )
  .unwrap()
});

pub(super) fn resource_paths(message: &str) -> Vec<String> {
  let message = message.replace('\\', "/").to_ascii_lowercase();
  // Panorama names sources, directly or through its {resources} alias; the VPK
  // stores them compiled under panorama/.
  let message = PANORAMA_SOURCE.replace_all(&message, |found: &regex::Captures| {
    let extension = if &found[2] == "xml" {
      "vxml_c"
    } else {
      "vcss_c"
    };
    format!("panorama/{}.{extension}", &found[1])
  });
  let mut paths = Vec::new();
  for found in RESOURCE.find_iter(&message) {
    let path = found.as_str();
    // A word boundary still matches before `.` or `-`, so `x.vmat_c.bak` would name the wrong file.
    let suffixed = message[found.end()..]
      .chars()
      .next()
      .is_some_and(|next| next.is_ascii_alphanumeric() || matches!(next, '_' | '.' | '-'));
    // A resource root inside a longer path would attribute a truncated suffix.
    let prefixed = message[..found.start()]
      .chars()
      .next_back()
      .is_some_and(|previous| {
        previous.is_ascii_alphanumeric() || matches!(previous, '/' | '_' | '.' | '-')
      });
    if suffixed || prefixed || path.split('/').any(|part| part == ".." || part == ".") {
      continue;
    }
    // Fatal errors can name the source vdata while the VPK stores the compiled resource.
    let path = if path.ends_with(".vdata") {
      format!("{path}_c")
    } else {
      path.to_string()
    };
    if !paths.contains(&path) {
      paths.push(path);
    }
  }
  paths
}

pub(super) fn find_suspect(
  game_path: &Path,
  fingerprint: &SessionFingerprint,
  abort_message: &str,
  parsing_errors: &[DmpParsingError],
) -> Option<CrashSuspect> {
  let message = abort_message.replace('\\', "/");
  if let Some(named) = ADDON_VPK.captures(&message) {
    // Only what follows the path: a folder in it can be called "corrupt" too.
    let is_corrupt = named
      .get(0)
      .is_some_and(|path| message[path.end()..].contains("corrupt"));
    return named_vpk_owner(
      game_path,
      fingerprint,
      &named["folder"],
      &named["pak"],
      is_corrupt,
    );
  }
  let mut suspect: Option<ResourceOwner> = None;
  for resource in resource_paths(abort_message) {
    let Some(found) = resource_owner(game_path, fingerprint, &resource).ok()? else {
      continue;
    };
    if let Some(previous) = &suspect {
      if previous.suspect.mod_id != found.suspect.mod_id || previous.vpk_path != found.vpk_path {
        return None;
      }
    } else {
      suspect = Some(found);
    }
  }
  // Deadlock may have updated since the crash; its files prove nothing then.
  let same_build = fingerprint.client_version.is_some()
    && perf_config::client_version(game_path) == fingerprint.client_version;
  let failure = LayoutFailure::parse(abort_message).filter(|_| same_build);
  match (suspect, failure) {
    (Some(mut owner), Some(failure)) if owner.suspect.resource_path == failure.layout => {
      owner.suspect.evidence = layout_evidence::find(
        game_path,
        &owner.vpk_path,
        &failure,
        parsing_errors,
        |include| matches!(resource_owner(game_path, fingerprint, include), Ok(None)),
      );
      Some(owner.suspect)
    }
    (Some(owner), _) => Some(owner.suspect),
    (None, Some(failure)) => broken_include_owner(game_path, fingerprint, &failure),
    (None, None) => None,
  }
}

/// The mod whose VPK the game reported by name.
fn named_vpk_owner(
  game_path: &Path,
  fingerprint: &SessionFingerprint,
  folder: &str,
  pak: &str,
  is_corrupt: bool,
) -> Option<CrashSuspect> {
  let mounted = fingerprint
    .addon_paths
    .iter()
    .find(|mounted| mounted.path.eq_ignore_ascii_case(folder))?;
  if addon_path_fingerprint(game_path, &mounted.path) != *mounted {
    return None;
  }
  let vpk = format!("{}_dir.vpk", pak.to_ascii_lowercase());
  let owner = mod_owner(game_path, fingerprint, &mounted.path, &vpk).ok()?;
  Some(CrashSuspect {
    resource_path: format!("{}/{vpk}", mounted.path),
    mod_id: owner.map(|item| item.remote_id.clone()),
    mod_name: owner.map(|item| item.name.clone()),
    vpk,
    evidence: is_corrupt.then_some(CrashEvidence::Unreadable),
  })
}

/// The game's own layout can fail over a style or script a mod replaced.
fn broken_include_owner(
  game_path: &Path,
  fingerprint: &SessionFingerprint,
  failure: &LayoutFailure,
) -> Option<CrashSuspect> {
  if failure.missing_panel.is_some() {
    return None;
  }
  let owners = layout_evidence::game_includes(game_path, &failure.layout)?
    .iter()
    .map(|include| resource_owner(game_path, fingerprint, include))
    .collect::<Result<Vec<_>, _>>()
    .ok()?;
  let mut broken = owners.into_iter().flatten().filter(|owner| {
    layout_evidence::is_unreadable(game_path, &owner.vpk_path, &owner.suspect.resource_path)
  });
  let mut owner = broken.next()?;
  if broken.any(|other| other.vpk_path != owner.vpk_path) {
    return None;
  }
  owner.suspect.evidence = Some(CrashEvidence::Unreadable);
  Some(owner.suspect)
}

struct ResourceOwner {
  vpk_path: PathBuf,
  suspect: CrashSuspect,
}

/// The mounted files can't be tied to the session, or can't be read.
struct Unresolved;

/// `Ok(None)` when no mounted addon VPK provides the resource.
fn resource_owner(
  game_path: &Path,
  fingerprint: &SessionFingerprint,
  resource: &str,
) -> Result<Option<ResourceOwner>, Unresolved> {
  if outranked_by_other_tool(game_path, resource)? {
    return Err(Unresolved);
  }
  for mounted in &fingerprint.addon_paths {
    if !mounted.path.starts_with("citadel/addons")
      || Path::new(&mounted.path)
        .components()
        .any(|part| !matches!(part, Component::Normal(_)))
    {
      return Err(Unresolved);
    }
    // Recovered reports must not blame a mod installed after the session.
    if addon_path_fingerprint(game_path, &mounted.path) != *mounted {
      return Err(Unresolved);
    }
    let directory = game_path.join("game").join(&mounted.path);
    if mounted.vpk_count == 0 {
      continue;
    }
    let entries = std::fs::read_dir(&directory)
      .and_then(|entries| entries.collect::<Result<Vec<_>, _>>())
      .map_err(|_| Unresolved)?;
    let mut vpks = entries
      .into_iter()
      .filter_map(|entry| {
        let name = entry.file_name().to_str()?.to_string();
        Some((VpkManager::enabled_vpk_number(&name)?, name, entry.path()))
      })
      .collect::<Vec<_>>();
    vpks.sort_by_key(|(number, _, _)| *number);
    for (_, name, path) in vpks {
      if !vpk_contains(&path, resource)? {
        continue;
      }
      let owner = mod_owner(game_path, fingerprint, &mounted.path, &name)?;
      return Ok(Some(ResourceOwner {
        vpk_path: path,
        suspect: CrashSuspect {
          resource_path: resource.to_string(),
          vpk: name,
          mod_id: owner.map(|item| item.remote_id.clone()),
          mod_name: owner.map(|item| item.name.clone()),
          evidence: None,
        },
      }));
    }
  }
  Ok(None)
}

fn vpk_contains(vpk: &Path, resource: &str) -> Result<bool, Unresolved> {
  let entries = VpkParser::parse_directory_from_file(vpk).map_err(|_| Unresolved)?;
  Ok(entries.iter().any(|entry| {
    entry
      .full_path
      .replace('\\', "/")
      .eq_ignore_ascii_case(resource)
  }))
}

/// Whether a search path another tool mounted ahead of the addons has the file.
fn outranked_by_other_tool(game_path: &Path, resource: &str) -> Result<bool, Unresolved> {
  let gameinfo =
    std::fs::read_to_string(perf_config::gameinfo_path(game_path)).map_err(|_| Unresolved)?;
  for path in paths_before_addons(&gameinfo).map_err(|_| Unresolved)? {
    let directory = game_path.join("game").join(path);
    if directory.join(resource).is_file() {
      return Ok(true);
    }
    let entries = match std::fs::read_dir(&directory) {
      Ok(entries) => entries,
      Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
      Err(_) => return Err(Unresolved),
    };
    for entry in entries {
      let entry = entry.map_err(|_| Unresolved)?;
      let is_vpk = entry
        .file_name()
        .to_string_lossy()
        .to_ascii_lowercase()
        .ends_with("_dir.vpk");
      if is_vpk && vpk_contains(&entry.path(), resource)? {
        return Ok(true);
      }
    }
  }
  Ok(false)
}

/// The profile's mod that installed the VPK; `None` for a VPK it didn't.
fn mod_owner<'a>(
  game_path: &Path,
  fingerprint: &'a SessionFingerprint,
  mounted_path: &str,
  vpk: &String,
) -> Result<Option<&'a ClientModRef>, Unresolved> {
  let relative = mounted_path.strip_prefix("citadel/").ok_or(Unresolved)?;
  let (root, profile) = relative.split_once('/').unwrap_or((relative, ""));
  let base = game_path.join("game/citadel/addons").join(profile);
  let manifest = ProfileVpkManifest::load(&base).map_err(|_| Unresolved)?;
  let shard = if root == "addons" {
    1
  } else {
    root
      .strip_prefix("addons")
      .and_then(|index| index.parse().ok())
      .ok_or(Unresolved)?
  };
  let mut owners = manifest.mods.iter().filter(|(_, entry)| {
    entry.enabled && entry.shard.get() == shard && entry.current_vpks.contains(vpk)
  });
  let owner = owners.next();
  if owners.next().is_some() {
    return Err(Unresolved);
  }
  Ok(owner.and_then(|(id, _)| {
    fingerprint
      .client
      .as_ref()?
      .mods
      .iter()
      .find(|item| &item.remote_id == id)
  }))
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::game_session::fingerprint::capture;
  use crate::game_session::types::ClientFingerprint;
  use crate::mod_manager::localization_overlay::layout_with;
  use crate::mod_manager::shard::ShardIndex;
  #[test]
  fn generic_access_violations_name_no_resources() {
    assert!(resource_paths("EXCEPTION_ACCESS_VIOLATION reading address 0x0").is_empty());
    assert_eq!(
      resource_paths(r"Fatal error: 'Scripts\Test.vdata'"),
      ["scripts/test.vdata_c"]
    );
    assert!(resource_paths("Couldn't load scripts/../secrets.vdata_c").is_empty());
    assert!(resource_paths("Couldn't load materials/test.vmat_c.bak").is_empty());
    assert!(resource_paths("Couldn't load ../materials/hud.vmat_c").is_empty());
    assert_eq!(
      resource_paths(
        "FATAL ERROR: Unable to load layout file 'file://{resources}/layout/hud.xml'.  This may indicate a problem with your local install files"
      ),
      ["panorama/layout/hud.vxml_c"]
    );
    assert_eq!(
      resource_paths("Failed to load file://{resources}/styles/hud.css"),
      ["panorama/styles/hud.vcss_c"]
    );
    assert!(resource_paths("Failed to load file://{resources}/../hud.xml").is_empty());
    assert_eq!(
      resource_paths(
        r"FATAL ERROR: Unable to find child 'KothCashInMeter' in layout file 'panorama\layout\citadel_hud_top_bar.xml'"
      ),
      ["panorama/layout/citadel_hud_top_bar.vxml_c"]
    );
  }
  fn gameinfo(paths: &[&str]) -> String {
    let mounts: String = paths.iter().map(|path| format!("Game {path}\n")).collect();
    format!("GameInfo {{ game \"citadel\"\nFileSystem {{ SearchPaths {{\n{mounts}}} }} }}")
  }
  fn write_vpk(dir: &Path, name: &str, resource: &str, contents: impl AsRef<[u8]>) {
    let source = tempfile::tempdir().unwrap();
    let target = source.path().join(resource);
    std::fs::create_dir_all(target.parent().unwrap()).unwrap();
    std::fs::write(&target, contents).unwrap();
    vpkmanager::pack_directory(source.path(), &dir.join(name)).unwrap();
  }
  #[test]
  fn rejects_resource_roots_embedded_in_other_paths() {
    for prefix in ["foo/", "/", "c:/", "./", "../", "foo\\", "-"] {
      assert!(resource_paths(&format!("Failed: {prefix}materials/hud.vmat_c")).is_empty());
    }
    assert_eq!(
      resource_paths("Failed: 'materials/hud.vmat_c'"),
      ["materials/hud.vmat_c"]
    );
  }
  #[test]
  fn resolves_the_winning_mounted_vpk_and_refuses_changed_files() {
    let game = tempfile::tempdir().unwrap();
    let data = tempfile::tempdir().unwrap();
    let directory = game.path().join("game/citadel/addons/profile_default");
    std::fs::create_dir_all(&directory).unwrap();
    std::fs::write(
      game.path().join("game/citadel/gameinfo.gi"),
      gameinfo(&["citadel/addons/profile_default"]),
    )
    .unwrap();
    let resource = "panorama/layout/hud.vxml_c";
    write_vpk(&directory, "pak01_dir.vpk", resource, "winner");
    write_vpk(&directory, "pak02_dir.vpk", resource, "loser");
    write_vpk(&directory, "3_pak03_dir.vpk", resource, "disabled");
    let mut manifest = ProfileVpkManifest::default();
    for (id, vpk) in [("1", "pak01_dir.vpk"), ("2", "pak02_dir.vpk")] {
      manifest.mark_enabled(id, vec![vpk.to_string()], vec![], None, ShardIndex::FIRST);
    }
    manifest.save(&directory).unwrap();
    let mut fingerprint = capture(game.path(), data.path(), &[]);
    fingerprint.client = Some(ClientFingerprint {
      profile_id: "default".into(),
      profile_name: "Default".into(),
      mods: vec![ClientModRef {
        remote_id: "1".into(),
        name: "HUD".into(),
        downloaded_at: None,
        variant: None,
        enabled_at: None,
      }],
    });
    let found = find_suspect(
      game.path(),
      &fingerprint,
      "Unable to load panorama/layout/hud.vxml_c",
      &[],
    )
    .unwrap();
    assert_eq!(found.mod_id.as_deref(), Some("1"));
    assert_eq!(found.mod_name.as_deref(), Some("HUD"));
    assert!(find_suspect(game.path(), &fingerprint, "Access violation", &[]).is_none());
    write_vpk(
      &directory,
      "pak01_dir.vpk",
      resource,
      "changed after the crash",
    );
    assert!(
      find_suspect(
        game.path(),
        &fingerprint,
        "Unable to load panorama/layout/hud.vxml_c",
        &[]
      )
      .is_none()
    );
  }
  #[test]
  fn proves_a_fault_only_the_mods_layout_has() {
    const LAYOUT: &str = "panorama/layout/hud.vxml_c";
    const STYLE: &str = "panorama/styles/hud.vcss_c";
    const GONE_FROM_GAME: &str = "panorama/styles/gone_from_game.vcss_c";
    const NO_CHILD: &str =
      r"FATAL ERROR: Unable to find child 'Clock' in layout file 'panorama\layout\hud.xml'";
    const NO_LAYOUT: &str =
      "FATAL ERROR: Unable to load layout file 'file://{resources}/layout/hud.xml'.  This may";
    let rejected = |file: &str| {
      vec![DmpParsingError {
        file: file.into(),
        message: "Unrecognized panel type: OldWheel".into(),
      }]
    };
    let panel = |panel: &str| {
      Some(CrashEvidence::MissingPanel {
        panel: panel.into(),
      })
    };
    let intact = layout_with(&["Clock"], &[], &[]);
    let with_old_wheel = layout_with(&["Clock"], &[], &["OldWheel"]);
    let cases = [
      (
        NO_CHILD,
        LAYOUT,
        layout_with(&[], &[], &[]),
        vec![],
        Some(panel("Clock")),
      ),
      (NO_CHILD, LAYOUT, intact.clone(), vec![], Some(None)),
      (
        NO_LAYOUT,
        LAYOUT,
        intact,
        rejected(r"panorama\layout\hud.xml"),
        Some(None),
      ),
      (
        NO_LAYOUT,
        LAYOUT,
        with_old_wheel.clone(),
        rejected(r"panorama\layout\hud.xml"),
        Some(Some(CrashEvidence::UnknownPanelType {
          panel_type: "OldWheel".into(),
        })),
      ),
      (
        NO_LAYOUT,
        LAYOUT,
        with_old_wheel,
        rejected(r"panorama\layout\other.xml"),
        Some(None),
      ),
      (
        NO_LAYOUT,
        LAYOUT,
        layout_with(&["Clock"], &["panorama/styles/gone.vcss_c"], &[]),
        vec![],
        Some(Some(CrashEvidence::MissingInclude {
          path: "panorama/styles/gone.vcss_c".into(),
        })),
      ),
      (
        NO_LAYOUT,
        LAYOUT,
        layout_with(&["Clock"], &[GONE_FROM_GAME], &[]),
        vec![],
        Some(None),
      ),
      (
        NO_LAYOUT,
        LAYOUT,
        b"junk".to_vec(),
        vec![],
        Some(Some(CrashEvidence::Unreadable)),
      ),
      (
        NO_LAYOUT,
        STYLE,
        b"junk".to_vec(),
        vec![],
        Some(Some(CrashEvidence::Unreadable)),
      ),
      (NO_CHILD, STYLE, b"junk".to_vec(), vec![], None),
    ];
    for (index, (message, resource, contents, parsing_errors, expected)) in
      cases.into_iter().enumerate()
    {
      let game = tempfile::tempdir().unwrap();
      let data = tempfile::tempdir().unwrap();
      let citadel = game.path().join("game/citadel");
      let addons = citadel.join("addons");
      std::fs::create_dir_all(&addons).unwrap();
      std::fs::create_dir_all(game.path().join("game/core")).unwrap();
      std::fs::write(citadel.join("gameinfo.gi"), gameinfo(&["citadel/addons"])).unwrap();
      write_vpk(
        &game.path().join("game/core"),
        "pak01_dir.vpk",
        STYLE,
        layout_with(&[], &[], &[]),
      );
      write_vpk(
        &citadel,
        "pak01_dir.vpk",
        LAYOUT,
        layout_with(&["Clock"], &[STYLE, GONE_FROM_GAME], &[]),
      );
      write_vpk(&addons, "pak01_dir.vpk", resource, contents);
      std::fs::write(citadel.join("steam.inf"), "ClientVersion=2\n").unwrap();
      let mut fingerprint = capture(game.path(), data.path(), &[]);
      let suspect = |fingerprint: &SessionFingerprint| {
        find_suspect(game.path(), fingerprint, message, &parsing_errors).map(|found| found.evidence)
      };
      assert_eq!(suspect(&fingerprint), expected, "case {index}");
      fingerprint.client_version = Some(1);
      assert_eq!(
        suspect(&fingerprint).flatten(),
        None,
        "case {index} after a game update"
      );
      std::fs::remove_file(citadel.join("steam.inf")).unwrap();
      fingerprint.client_version = None;
      assert_eq!(
        suspect(&fingerprint).flatten(),
        None,
        "case {index} with an unknown game version"
      );
    }
  }
  #[test]
  fn finds_the_mod_whose_vpk_the_game_names() {
    let game = tempfile::tempdir().unwrap();
    let data = tempfile::tempdir().unwrap();
    let citadel = game.path().join("game/citadel");
    let addons = citadel.join("addons");
    std::fs::create_dir_all(&addons).unwrap();
    std::fs::write(citadel.join("gameinfo.gi"), gameinfo(&["citadel/addons"])).unwrap();
    std::fs::write(addons.join("pak82_dir.vpk"), "junk").unwrap();
    let mut manifest = ProfileVpkManifest::default();
    manifest.mark_enabled(
      "1",
      vec!["pak82_dir.vpk".into()],
      vec![],
      None,
      ShardIndex::FIRST,
    );
    manifest.save(&addons).unwrap();
    let mut fingerprint = capture(game.path(), data.path(), &[]);
    fingerprint.client = Some(ClientFingerprint {
      profile_id: "default".into(),
      profile_name: "Default".into(),
      mods: vec![ClientModRef {
        remote_id: "1".into(),
        name: "Skin".into(),
        downloaded_at: None,
        variant: None,
        enabled_at: None,
      }],
    });
    let suspect = |message: &str| {
      find_suspect(game.path(), &fingerprint, message, &[])
        .map(|found| (found.mod_name, found.evidence))
    };
    let skin = Some("Skin".to_string());
    assert_eq!(
      suspect(r"VPK directory for 'C:\Deadlock\game\citadel\addons\pak82.vpk' corrupt"),
      Some((skin.clone(), Some(CrashEvidence::Unreadable)))
    );
    assert_eq!(
      suspect(
        r#"Error reading from loaded packed store "C:\corrupt\Deadlock\game\citadel\addons\pak82_dir.vpk""#
      ),
      Some((skin, None))
    );
    assert_eq!(
      suspect(r"Content file c:\deadlock\game\citadel\pak01.vpk is corrupt."),
      None
    );
  }
  #[test]
  fn blames_no_mod_when_another_owner_is_possible() {
    const LAYOUT: &str = "panorama/layout/hud.vxml_c";
    const BROKEN: &str = "panorama/styles/a.vcss_c";
    const SIBLING: &str = "panorama/styles/b.vcss_c";
    let message = "Unable to load layout file 'file://{resources}/layout/hud.xml'";
    let game = tempfile::tempdir().unwrap();
    let data = tempfile::tempdir().unwrap();
    let citadel = game.path().join("game/citadel");
    let addons = citadel.join("addons");
    let deadworks = citadel.join("deadworks_mods");
    let core = game.path().join("game/core");
    for directory in [&addons, &deadworks, &core] {
      std::fs::create_dir_all(directory).unwrap();
    }
    std::fs::write(citadel.join("steam.inf"), "ClientVersion=2\n").unwrap();
    std::fs::write(
      citadel.join("gameinfo.gi"),
      gameinfo(&["citadel/deadworks_mods", "citadel/addons", "citadel"]),
    )
    .unwrap();
    write_vpk(
      &citadel,
      "pak01_dir.vpk",
      LAYOUT,
      layout_with(&[], &[BROKEN, SIBLING], &[]),
    );
    write_vpk(&core, "pak01_dir.vpk", BROKEN, layout_with(&[], &[], &[]));
    write_vpk(&addons, "pak01_dir.vpk", BROKEN, "junk");
    write_vpk(&addons, "pak02_dir.vpk", SIBLING, "other");
    let fingerprint = capture(game.path(), data.path(), &[]);
    let suspect = || find_suspect(game.path(), &fingerprint, message, &[]);
    assert_eq!(suspect().unwrap().vpk, "pak01_dir.vpk");

    write_vpk(&deadworks, "pak01_dir.vpk", BROKEN, "outranks the mod");
    assert!(suspect().is_none());
    std::fs::remove_file(deadworks.join("pak01_dir.vpk")).unwrap();
    assert!(suspect().is_some());

    let mut manifest = ProfileVpkManifest::default();
    for id in ["1", "2"] {
      manifest.mark_enabled(
        id,
        vec!["pak02_dir.vpk".into()],
        vec![],
        None,
        ShardIndex::FIRST,
      );
    }
    manifest.save(&addons).unwrap();
    assert!(suspect().is_none());
  }
  #[test]
  fn follows_mounted_search_path_order_across_shards() {
    let game = tempfile::tempdir().unwrap();
    let data = tempfile::tempdir().unwrap();
    let base = game.path().join("game/citadel/addons/profile_default");
    let later = game.path().join("game/citadel/addons2/profile_default");
    std::fs::create_dir_all(&base).unwrap();
    std::fs::create_dir_all(&later).unwrap();
    std::fs::write(
      game.path().join("game/citadel/gameinfo.gi"),
      gameinfo(&[
        "citadel/addons/profile_default",
        "citadel/addons2/profile_default",
      ]),
    )
    .unwrap();
    let resource = "scripts/heroes/test.vdata_c";
    write_vpk(&base, "pak40_dir.vpk", resource, "first shard");
    write_vpk(&later, "pak01_dir.vpk", resource, "second shard");
    let mut manifest = ProfileVpkManifest::default();
    manifest.mark_enabled(
      "1",
      vec!["pak40_dir.vpk".into()],
      vec![],
      None,
      ShardIndex::FIRST,
    );
    manifest.mark_enabled(
      "2",
      vec!["pak01_dir.vpk".into()],
      vec![],
      None,
      ShardIndex::new(2).unwrap(),
    );
    manifest.save(&base).unwrap();
    let mut fingerprint = capture(game.path(), data.path(), &[]);
    let message = "Fatal error loading scripts/heroes/test.vdata_c";
    assert_eq!(
      find_suspect(game.path(), &fingerprint, message, &[])
        .unwrap()
        .vpk,
      "pak40_dir.vpk"
    );
    fingerprint.addon_paths.reverse();
    assert_eq!(
      find_suspect(game.path(), &fingerprint, message, &[])
        .unwrap()
        .vpk,
      "pak01_dir.vpk"
    );
  }
}
