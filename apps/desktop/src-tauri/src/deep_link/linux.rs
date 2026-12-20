use std::ffi::OsStr;
use std::path::PathBuf;

use super::SCHEMES;

pub(super) fn data_dirs(home: Option<PathBuf>, dirs: Option<&OsStr>) -> Vec<PathBuf> {
  let dirs = dirs
    .filter(|dirs| !dirs.is_empty())
    .unwrap_or_else(|| OsStr::new("/usr/local/share:/usr/share"));
  home
    .into_iter()
    .chain(std::env::split_paths(dirs))
    .filter(|dir| dir.is_absolute())
    .collect()
}

fn handles_mod_links(entry: &str) -> bool {
  let mut forwards_url = false;
  let mut mime_types = "";
  let mut lines = entry.lines();
  if !lines.any(|line| line == "[Desktop Entry]") {
    return false;
  }
  for line in lines.take_while(|line| !line.starts_with('[')) {
    let Some((key, value)) = line.split_once('=') else {
      continue;
    };
    match (key.trim(), value.trim()) {
      ("Hidden", "true") => return false,
      ("Exec", exec) => {
        forwards_url = exec
          .split_whitespace()
          .any(|arg| matches!(arg, "%u" | "%U"));
      }
      ("MimeType", types) => mime_types = types,
      _ => {}
    }
  }
  forwards_url
    && SCHEMES.iter().all(|scheme| {
      mime_types
        .split(';')
        .any(|mime| mime.strip_prefix("x-scheme-handler/") == Some(scheme.trim_end_matches(':')))
    })
}

#[derive(Debug, PartialEq, Eq)]
pub(super) enum HandlerAction {
  Register,
  RemoveLegacyHandler,
  UseFlatpakDesktopFile,
}

pub(super) fn handler_action(
  flatpak: bool,
  appimage: bool,
  debug_build: bool,
  dirs: &[PathBuf],
) -> HandlerAction {
  if flatpak {
    return HandlerAction::UseFlatpakDesktopFile;
  }
  if appimage || debug_build {
    return HandlerAction::Register;
  }

  // A standalone release or a temporary Nix shell may have no desktop entry
  // visible to the user's desktop session.
  let packaged = [
    "Deadlock.Mod.Manager.desktop",
    "Deadlock Mod Manager.desktop",
    "deadlock-modmanager.desktop",
    "deadlock-mod-manager.desktop",
  ]
  .iter()
  .any(|name| {
    dirs
      .iter()
      .find_map(|dir| std::fs::read_to_string(dir.join("applications").join(name)).ok())
      .is_some_and(|entry| handles_mod_links(&entry))
  });
  if packaged {
    HandlerAction::RemoveLegacyHandler
  } else {
    HandlerAction::Register
  }
}

#[cfg(test)]
mod tests {
  use super::{HandlerAction, data_dirs, handler_action};

  const ENTRY: &str = include_str!("../../../flatpak/dev.stormix.deadlock-mod-manager.desktop");

  #[test]
  fn only_retires_the_legacy_handler_with_a_packaged_replacement() {
    let root = tempfile::tempdir().unwrap();
    let applications = root.path().join("share/applications");
    std::fs::create_dir_all(&applications).unwrap();
    let dirs =
      std::env::join_paths([root.path().join("other"), root.path().join("share")]).unwrap();
    let home = root.path().join("home");
    let dirs = data_dirs(Some(home.clone()), Some(&dirs));
    let action = || handler_action(false, false, false, &dirs);

    assert_eq!(action(), HandlerAction::Register);
    std::fs::write(
      applications.join("deadlock-mod-manager-handler.desktop"),
      ENTRY,
    )
    .unwrap();
    assert_eq!(action(), HandlerAction::Register);

    let stale = applications.join("Deadlock Mod Manager.desktop");
    std::fs::write(&stale, ENTRY.replace(" %u", "")).unwrap();
    assert_eq!(action(), HandlerAction::Register);
    std::fs::write(&stale, ENTRY.replace("x-scheme-handler/dlmm;", "")).unwrap();
    assert_eq!(action(), HandlerAction::Register);

    for name in [
      "Deadlock.Mod.Manager.desktop",
      "Deadlock Mod Manager.desktop",
      "deadlock-modmanager.desktop",
      "deadlock-mod-manager.desktop",
    ] {
      let file = applications.join(name);
      std::fs::write(&file, ENTRY).unwrap();
      assert_eq!(action(), HandlerAction::RemoveLegacyHandler);
      std::fs::remove_file(file).unwrap();
    }

    std::fs::write(&stale, ENTRY).unwrap();
    std::fs::create_dir_all(home.join("applications")).unwrap();
    let user_entry = home.join("applications/Deadlock Mod Manager.desktop");
    let spaced = ENTRY.replace('=', " = ");
    std::fs::write(&user_entry, &spaced).unwrap();
    assert_eq!(action(), HandlerAction::RemoveLegacyHandler);
    std::fs::write(&user_entry, format!("{spaced}\nHidden = true\n")).unwrap();
    assert_eq!(action(), HandlerAction::Register);
    std::fs::write(&user_entry, "[Desktop Entry]\nHidden=true\n").unwrap();
    assert_eq!(action(), HandlerAction::Register);
  }

  #[test]
  fn keeps_flatpak_appimage_and_debug_registration_independent_of_packages() {
    let root = tempfile::tempdir().unwrap();
    let applications = root.path().join("applications");
    std::fs::create_dir(&applications).unwrap();
    std::fs::write(applications.join("Deadlock Mod Manager.desktop"), ENTRY).unwrap();
    let dirs = &[root.path().to_path_buf()];
    assert_eq!(
      handler_action(false, true, false, dirs),
      HandlerAction::Register
    );
    assert_eq!(
      handler_action(false, false, true, dirs),
      HandlerAction::Register
    );
    assert_eq!(
      handler_action(true, false, false, dirs),
      HandlerAction::UseFlatpakDesktopFile
    );
  }
}
