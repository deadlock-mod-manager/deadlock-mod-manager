use crate::errors::Error;
use crate::mod_manager::steam_uri_launcher::{SteamUriLaunchRequest, redacted_steam_uri};
use log;
#[cfg(target_os = "linux")]
use std::path::Path;
use std::path::PathBuf;

const DEADLOCK_APP_ID: u32 = 1422450;

/// Steam build id from the `appmanifest_1422450.acf` next to the install. It
/// changes on every game update, which is also when Steam rewrites
/// `gameinfo.gi` and drops our search paths.
pub fn installed_build_id(game_path: &std::path::Path) -> Option<u64> {
  let manifest = game_path
    .parent()?
    .parent()?
    .join(format!("appmanifest_{DEADLOCK_APP_ID}.acf"));
  parse_manifest_build_id(&std::fs::read_to_string(manifest).ok()?)
}

fn parse_manifest_build_id(manifest: &str) -> Option<u64> {
  manifest.lines().find_map(|line| {
    let mut fields = line.split('"').filter(|field| !field.trim().is_empty());
    match (fields.next(), fields.next()) {
      (Some(key), Some(value)) if key.eq_ignore_ascii_case("buildid") => value.parse().ok(),
      _ => None,
    }
  })
}

/// Manages Steam integration and game path detection
pub struct SteamManager {
  steam_dir: Option<steamlocate::SteamDir>,
  game_path: Option<PathBuf>,
}

fn push_unique_steam_dir(
  steam_dirs: &mut Vec<steamlocate::SteamDir>,
  steam_dir: steamlocate::SteamDir,
) {
  // ~/.steam/steam and ~/.steam/root are symlinks to the real install, so
  // compare resolved paths to avoid scanning the same libraries twice.
  let resolved = |path: &std::path::Path| std::fs::canonicalize(path).unwrap_or(path.to_path_buf());
  let steam_dir_path = resolved(steam_dir.path());
  if steam_dirs
    .iter()
    .all(|candidate| resolved(candidate.path()) != steam_dir_path)
  {
    steam_dirs.push(steam_dir);
  }
}

/// Directory holding every snap's per-user data (`~/snap`). Inside a snap,
/// `SNAP_USER_DATA` is this snap's own `~/snap/<name>/<revision>`, so Steam's
/// data sits two levels up.
#[cfg(target_os = "linux")]
fn linux_snap_dir(home_dir: &Path, snap_user_data: Option<&Path>) -> PathBuf {
  snap_user_data
    .and_then(|path| path.parent()?.parent())
    .map(Path::to_path_buf)
    .unwrap_or_else(|| home_dir.join("snap"))
}

/// steamlocate only returns the first Steam directory it finds and checks
/// Flatpak before native, so a leftover Flatpak Steam hides a native (deb)
/// install. List every known location and let `find_game` try each one.
#[cfg(target_os = "linux")]
fn linux_steam_dir_candidates(home_dir: &Path, snap_dir: &Path) -> Vec<PathBuf> {
  vec![
    home_dir.join(".local/share/Steam"),
    home_dir.join(".steam/steam"),
    home_dir.join(".steam/root"),
    // Debian/Ubuntu/Mint `steam-installer` package
    home_dir.join(".steam/debian-installation"),
    home_dir.join(".var/app/com.valvesoftware.Steam/data/Steam"),
    home_dir.join(".var/app/com.valvesoftware.Steam/.local/share/Steam"),
    home_dir.join(".var/app/com.valvesoftware.Steam/.steam/steam"),
    home_dir.join(".var/app/com.valvesoftware.Steam/.steam/root"),
    snap_dir.join("steam/common/.local/share/Steam"),
    snap_dir.join("steam/common/.steam/steam"),
  ]
}

/// Steam installed as a Flatpak or Snap. Its steam.sh needs the sandbox
/// runtime; run on the host it fails with "missing 32-bit libraries".
#[cfg(target_os = "linux")]
#[derive(Debug)]
enum SandboxedSteam {
  Flatpak,
  Snap,
}

#[cfg(target_os = "linux")]
impl SandboxedSteam {
  /// `~/.steam/steam` can symlink into either sandbox, so the resolved path is
  /// checked.
  fn detect(steam_exe: &Path) -> Option<Self> {
    let path = std::fs::canonicalize(steam_exe).unwrap_or_else(|_| steam_exe.to_path_buf());
    let components: Vec<_> = path.components().map(|c| c.as_os_str()).collect();
    if components
      .windows(3)
      .any(|w| w[0] == ".var" && w[1] == "app" && w[2] == "com.valvesoftware.Steam")
    {
      Some(Self::Flatpak)
    } else if components
      .windows(2)
      .any(|w| w[0] == "snap" && w[1] == "steam")
    {
      Some(Self::Snap)
    } else {
      None
    }
  }

  fn launch_request(&self, steam_uri: &str) -> SteamUriLaunchRequest {
    let (program, args) = match self {
      Self::Flatpak => ("flatpak", ["run", "com.valvesoftware.Steam"]),
      Self::Snap => ("snap", ["run", "steam"]),
    };
    SteamUriLaunchRequest::wrapped(
      PathBuf::from(program),
      args.map(std::ffi::OsString::from).to_vec(),
      steam_uri.to_string(),
    )
  }
}

/// Where the mod manager runs, as far as launching Steam is concerned.
#[cfg(target_os = "linux")]
#[derive(Clone, Copy)]
enum LinuxHost {
  Native,
  /// The mod manager is a Flatpak and can only reach Steam through the portal.
  Flatpak,
  /// The `steam.sh` that Steam unpacks into its install directory expects an
  /// FHS distro and exits 71 here. Only the nixpkgs `steam` wrapper on `PATH`
  /// can start Steam.
  NixOs,
}

#[cfg(target_os = "linux")]
impl LinuxHost {
  fn detect() -> Self {
    if crate::flatpak::running_in_flatpak() {
      Self::Flatpak
    } else if Path::new("/etc/NIXOS").exists() {
      Self::NixOs
    } else {
      Self::Native
    }
  }
}

#[cfg(target_os = "linux")]
fn linux_fallback_steam_dirs(home_dir: &Path, snap_dir: &Path) -> Vec<steamlocate::SteamDir> {
  let mut steam_dirs = Vec::new();
  for candidate in linux_steam_dir_candidates(home_dir, snap_dir) {
    if let Ok(steam_dir) = steamlocate::SteamDir::from_dir(&candidate) {
      log::info!(
        "Steam fallback candidate path found: {:?}",
        steam_dir.path()
      );
      push_unique_steam_dir(&mut steam_dirs, steam_dir);
    }
  }
  steam_dirs
}

/// Windows Steam in every Wine bottle we know of.
#[cfg(target_os = "macos")]
fn macos_bottle_steam_dirs() -> Vec<steamlocate::SteamDir> {
  let Some(home) = dirs::home_dir() else {
    return Vec::new();
  };
  let mut steam_dirs = Vec::new();
  for bottle in crate::mod_manager::wine_bottle::find_steam_bottles(&home) {
    if let Ok(steam_dir) = steamlocate::SteamDir::from_dir(&bottle.steam_root) {
      log::info!(
        "Steam found in {:?} bottle {:?}: {}",
        bottle.wrapper,
        bottle.name,
        bottle.steam_root.display()
      );
      push_unique_steam_dir(&mut steam_dirs, steam_dir);
    }
  }
  steam_dirs
}

#[cfg(target_os = "macos")]
const MAC_STEAM_BUNDLE_ID: &str = "com.valvesoftware.steam";

/// Whether the game at `game_path` is in a native Mac Steam library. Mac
/// Steam can run the Windows build through a compatibility tool such as NotProton.
#[cfg(target_os = "macos")]
fn native_steam_has_game(
  steam_dirs: &[steamlocate::SteamDir],
  game_path: &std::path::Path,
) -> bool {
  let resolved = |path: &std::path::Path| std::fs::canonicalize(path).unwrap_or(path.to_path_buf());
  let game_path = resolved(game_path);
  steam_dirs
    .iter()
    .filter(|steam_dir| crate::mod_manager::wine_bottle::prefix_of(steam_dir.path()).is_none())
    .filter_map(|steam_dir| find_game_in(steam_dir).ok().flatten())
    .any(|installed| resolved(&installed) == game_path)
}

/// Opens the URI in native Mac Steam by bundle id, because a wrapper's Windows
/// Steam may be registered as the handler for `steam://`.
#[cfg(target_os = "macos")]
fn native_steam_launch_request(steam_uri: &str) -> SteamUriLaunchRequest {
  SteamUriLaunchRequest::wrapped(
    PathBuf::from("open"),
    vec!["-b".into(), MAC_STEAM_BUNDLE_ID.into()],
    steam_uri.to_string(),
  )
}

/// steamlocate only reads `InstallPath` under HKLM, which a moved or restored
/// Steam can leave missing or pointing at an old folder. Steam rewrites the
/// per-user `SteamPath` on every start, and most installs use the default folder.
#[cfg(target_os = "windows")]
fn windows_fallback_steam_dirs() -> Vec<steamlocate::SteamDir> {
  let mut candidates = Vec::new();
  if let Ok(steam_path) = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER)
    .open_subkey("Software\\Valve\\Steam")
    .and_then(|key| key.get_value::<String, _>("SteamPath"))
  {
    candidates.push(PathBuf::from(steam_path));
  }
  if let Some(program_files) = std::env::var_os("ProgramFiles(x86)") {
    candidates.push(PathBuf::from(program_files).join("Steam"));
  }

  let mut steam_dirs = Vec::new();
  for candidate in candidates {
    if let Ok(steam_dir) = steamlocate::SteamDir::from_dir(&candidate) {
      log::info!(
        "Steam fallback candidate path found: {:?}",
        steam_dir.path()
      );
      push_unique_steam_dir(&mut steam_dirs, steam_dir);
    }
  }
  steam_dirs
}

fn steam_executable(steam_dir: &steamlocate::SteamDir) -> PathBuf {
  #[cfg(target_os = "windows")]
  let steam_exe = steam_dir.path().join("steam.exe");

  #[cfg(target_os = "linux")]
  let steam_exe = steam_dir.path().join("steam.sh");

  // Windows Steam in a bottle. Native Mac Steam is opened by bundle id instead.
  #[cfg(target_os = "macos")]
  let steam_exe = steam_dir.path().join("steam.exe");

  steam_exe
}

fn find_game_in(steam_dir: &steamlocate::SteamDir) -> Result<Option<PathBuf>, steamlocate::Error> {
  // A bottle's libraryfolders.vdf records Windows paths, which steamlocate
  // can't open on the host.
  #[cfg(target_os = "macos")]
  if crate::mod_manager::wine_bottle::prefix_of(steam_dir.path()).is_some() {
    return Ok(crate::mod_manager::wine_bottle::find_app_dir(
      steam_dir.path(),
      DEADLOCK_APP_ID,
    ));
  }
  Ok(
    steam_dir
      .find_app(DEADLOCK_APP_ID)?
      .map(|(game, library)| library.resolve_app_dir(&game)),
  )
}

fn resolve_game_from_steam_dirs(
  steam_dirs: Vec<steamlocate::SteamDir>,
) -> Option<(steamlocate::SteamDir, PathBuf)> {
  let total_candidates = steam_dirs.len();

  for (index, steam_dir) in steam_dirs.into_iter().enumerate() {
    match find_game_in(&steam_dir) {
      Ok(Some(game_path)) => {
        if game_path.exists() {
          return Some((steam_dir, game_path));
        }
      }
      Ok(None) => {}
      Err(error) => {
        log::warn!(
          "Failed to inspect Steam directory candidate {}/{} at {:?} while locating Deadlock: {error}",
          index + 1,
          total_candidates,
          steam_dir.path()
        );
      }
    }
  }

  None
}

impl SteamManager {
  pub fn new() -> Self {
    Self {
      steam_dir: None,
      game_path: None,
    }
  }

  /// Find and locate Steam installation
  pub fn find_steam(&mut self) -> Result<&steamlocate::SteamDir, Error> {
    if self.steam_dir.is_none() {
      let steam_dir = self
        .candidate_steam_dirs()
        .into_iter()
        .next()
        .ok_or(Error::SteamNotFound)?;
      self.steam_dir = Some(steam_dir);
    }

    Ok(self.steam_dir.as_ref().unwrap())
  }

  /// Find the Deadlock game installation path
  pub fn find_game(&mut self) -> Result<&PathBuf, Error> {
    if self.game_path.is_none() {
      let (steam_dir, game_path) =
        resolve_game_from_steam_dirs(self.candidate_steam_dirs()).ok_or(Error::GameNotFound)?;

      log::info!("Game path found: {game_path:?}");
      self.steam_dir = Some(steam_dir);
      self.game_path = Some(game_path);
    }

    Ok(self.game_path.as_ref().unwrap())
  }

  /// Get the current game path if available
  pub fn get_game_path(&self) -> Option<&PathBuf> {
    self.game_path.as_ref()
  }

  pub fn set_steam_dir(&mut self, path: PathBuf) -> Result<(), Error> {
    if !path.exists() {
      return Err(Error::InvalidInput(
        "Invalid Steam path: directory does not exist".to_string(),
      ));
    }

    // steamlocate's from_dir only checks that the path is a directory.
    if !path.join("steamapps").is_dir() {
      return Err(Error::InvalidInput(
        "Invalid Steam path: not a valid Steam installation directory".to_string(),
      ));
    }

    let steam_dir = steamlocate::SteamDir::from_dir(&path).map_err(|_| {
      Error::InvalidInput(
        "Invalid Steam path: not a valid Steam installation directory".to_string(),
      )
    })?;

    log::info!("Manually set Steam path to: {path:?}");
    self.steam_dir = Some(steam_dir);
    Ok(())
  }

  pub fn clear_steam_dir(&mut self) {
    self.steam_dir = None;
  }

  pub fn get_steam_path(&self) -> Option<PathBuf> {
    self
      .steam_dir
      .as_ref()
      .map(|steam_dir| steam_dir.path().to_path_buf())
  }

  pub fn crosshair_userdata_path(&self) -> Result<PathBuf, Error> {
    self.get_steam_path().ok_or(Error::SteamNotFound)?;
    self
      .active_userdata_path()
      .ok_or_else(|| Error::InvalidInput("Sign in to Steam before changing crosshairs".into()))
  }

  /// `userdata/<account>/1422450` for the account signed in to Steam.
  pub fn active_userdata_path(&self) -> Option<PathBuf> {
    // A dev peer shares the Steam account with the first instance, so its
    // crosshair and video edits go to a folder of its own.
    if let Some(game) = crate::runtime_environment::dev_peer_game_path() {
      return Some(
        game
          .join("steam-userdata")
          .join(DEADLOCK_APP_ID.to_string()),
      );
    }
    let steam = self.get_steam_path()?;
    let account = crate::steam_user::list_accounts_in(&steam)
      .into_iter()
      .find(|account| account.is_active)?;
    Some(
      steam
        .join("userdata")
        .join(account.account_id.to_string())
        .join(DEADLOCK_APP_ID.to_string()),
    )
  }

  /// Set the game path manually
  pub fn set_game_path(&mut self, path: PathBuf) -> Result<(), Error> {
    if !path.exists() {
      return Err(Error::GameNotFound);
    }

    let gameinfo_path = path.join("game").join("citadel").join("gameinfo.gi");
    if !gameinfo_path.exists() {
      return Err(Error::InvalidInput(
        "Invalid game path: gameinfo.gi not found in game/citadel directory".to_string(),
      ));
    }

    if self.game_path.as_ref() != Some(&path) {
      log::info!("Game path set to: {path:?}");
    }
    self.game_path = Some(path);
    Ok(())
  }

  /// Get the Steam executable path for launching games. Falls back to
  /// detection when the cached Steam directory has no client, or when a
  /// manually set game path meant detection never ran.
  pub fn get_steam_executable(&self) -> Result<PathBuf, Error> {
    self
      .candidate_steam_dirs()
      .iter()
      .map(steam_executable)
      .find(|steam_exe| steam_exe.exists())
      .ok_or(Error::SteamNotFound)
  }

  #[cfg(target_os = "linux")]
  fn linux_uri_launch_request(&self, steam_uri: &str, host: LinuxHost) -> SteamUriLaunchRequest {
    match host {
      LinuxHost::Flatpak => {
        log::info!("Launching Steam URI through the Flatpak portal");
        return SteamUriLaunchRequest::portal(PathBuf::from("xdg-open"), steam_uri.to_string());
      }
      LinuxHost::NixOs => {
        log::info!("Launching Steam URI through the steam wrapper on PATH");
        return SteamUriLaunchRequest::direct(PathBuf::from("steam"), steam_uri.to_string());
      }
      LinuxHost::Native => {}
    }

    match self.get_steam_executable() {
      Ok(steam_exe) => match SandboxedSteam::detect(&steam_exe) {
        Some(sandbox) => {
          log::info!(
            "Launching {sandbox:?} Steam through its sandbox: {}",
            steam_exe.display()
          );
          sandbox.launch_request(steam_uri)
        }
        None => {
          log::info!(
            "Launching via Steam executable directly: {}",
            steam_exe.display()
          );
          SteamUriLaunchRequest::direct(steam_exe, steam_uri.to_string())
        }
      },
      Err(_) => {
        log::info!("No Steam executable found, falling back to xdg-open");
        SteamUriLaunchRequest::portal(PathBuf::from("xdg-open"), steam_uri.to_string())
      }
    }
  }

  /// Hands the URI to the Steam that holds the game: the one in a bottle,
  /// through the wrapper that manages that bottle, or else native Mac Steam.
  #[cfg(target_os = "macos")]
  fn macos_uri_launch_request(&self, steam_uri: &str) -> Result<SteamUriLaunchRequest, Error> {
    use crate::mod_manager::wine_bottle::{self, BottleLaunch};

    let home = dirs::home_dir().ok_or(Error::SteamNotFound)?;
    let bottles = wine_bottle::find_steam_bottles(&home);
    // Only the bottle that installed the game has the mods; a game installed
    // after startup is looked up here, since game_path is set only once.
    let game_path = self.game_path.clone().or_else(|| {
      self
        .candidate_steam_dirs()
        .iter()
        .find_map(|steam_dir| find_game_in(steam_dir).ok().flatten())
    });
    let bottle = game_path
      .as_deref()
      .and_then(|game_path| wine_bottle::bottle_for_game(&bottles, game_path, DEADLOCK_APP_ID));
    let Some(bottle) = bottle else {
      if let Some(game_path) = game_path.as_deref()
        && native_steam_has_game(&self.candidate_steam_dirs(), game_path)
      {
        log::info!("Launching Deadlock through native Mac Steam");
        return Ok(native_steam_launch_request(steam_uri));
      }
      log::warn!("No known bottle or Mac Steam library has Deadlock; asking the user to start it");
      return Err(Error::LaunchFromWrapper);
    };
    log::info!(
      "Launching through {:?} bottle {:?}",
      bottle.wrapper,
      bottle.name
    );
    match wine_bottle::bottle_launch(
      bottle,
      &bottles,
      steam_uri,
      DEADLOCK_APP_ID,
      wine_bottle::crossover_wine(&home),
    )? {
      BottleLaunch::Command { program, args } => Ok(SteamUriLaunchRequest::wrapped(
        program,
        args,
        steam_uri.to_string(),
      )),
      BottleLaunch::Link(link) => Ok(SteamUriLaunchRequest::direct(PathBuf::from("open"), link)),
    }
  }

  /// Prepare a request to launch Deadlock through Steam with optional arguments.
  pub fn game_launch_request(&self, additional_args: &str) -> Result<SteamUriLaunchRequest, Error> {
    let steam_uri = format!("steam://run/{DEADLOCK_APP_ID}//{additional_args}");
    self.uri_launch_request(&steam_uri)
  }

  /// Hand a `steam://` URI to the Steam client.
  ///
  /// `steam://connect/<ip:port>` is the only join path Steam treats as
  /// first-class: it launches the game when it is closed and hands the
  /// address to an already running client, which `steam://run//+connect`
  /// cannot do.
  pub fn uri_launch_request(&self, steam_uri: &str) -> Result<SteamUriLaunchRequest, Error> {
    log::info!("Opening Steam URI: {}", redacted_steam_uri(steam_uri));

    #[cfg(target_os = "windows")]
    {
      let steam_exe = self.get_steam_executable()?;
      Ok(SteamUriLaunchRequest::direct(
        steam_exe,
        steam_uri.to_string(),
      ))
    }

    #[cfg(target_os = "linux")]
    {
      Ok(self.linux_uri_launch_request(steam_uri, LinuxHost::detect()))
    }

    #[cfg(target_os = "macos")]
    {
      self.macos_uri_launch_request(steam_uri)
    }

    #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
    Err(Error::GameLaunchFailed(
      "Steam URI launching is unsupported on this platform".to_string(),
    ))
  }

  fn candidate_steam_dirs(&self) -> Vec<steamlocate::SteamDir> {
    let mut steam_dirs = Vec::new();

    if let Some(steam_dir) = self.steam_dir.clone() {
      push_unique_steam_dir(&mut steam_dirs, steam_dir);
    }

    // Ahead of steamlocate's pick, native Mac Steam, so a bottle wins when both
    // have the game.
    #[cfg(target_os = "macos")]
    for steam_dir in macos_bottle_steam_dirs() {
      push_unique_steam_dir(&mut steam_dirs, steam_dir);
    }

    if let Ok(steam_dir) = steamlocate::SteamDir::locate() {
      log::info!("Steam path from steamlocate: {:?}", steam_dir.path());
      push_unique_steam_dir(&mut steam_dirs, steam_dir);
    }

    #[cfg(target_os = "linux")]
    if let Some(home_dir) = std::env::var_os("HOME").map(PathBuf::from) {
      let snap_user_data = std::env::var_os("SNAP_USER_DATA").map(PathBuf::from);
      let snap_dir = linux_snap_dir(&home_dir, snap_user_data.as_deref());
      for steam_dir in linux_fallback_steam_dirs(&home_dir, &snap_dir) {
        push_unique_steam_dir(&mut steam_dirs, steam_dir);
      }
    }

    #[cfg(target_os = "windows")]
    {
      for steam_dir in windows_fallback_steam_dirs() {
        push_unique_steam_dir(&mut steam_dirs, steam_dir);
      }
      // A stale registry path can still hold an old steamapps folder. Without
      // steam.exe it would win game detection and then fail every launch.
      let cached = self.get_steam_path();
      steam_dirs.retain(|steam_dir| {
        cached.as_deref() == Some(steam_dir.path()) || steam_executable(steam_dir).exists()
      });
    }

    steam_dirs
  }
}

impl Default for SteamManager {
  fn default() -> Self {
    Self::new()
  }
}

#[cfg(test)]
mod manifest_tests {
  #[test]
  fn crosshair_userdata_uses_account_in_configured_steam_installation() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("custom-steam");
    std::fs::create_dir_all(root.join("steamapps")).unwrap();
    let steam = steamlocate::SteamDir::from_dir(&root).unwrap();
    let root = steam.path().to_path_buf();
    std::fs::create_dir_all(root.join("config")).unwrap();
    std::fs::write(root.join("config/loginusers.vdf"),
      "\"users\" { \"76561197960265851\" { \"AccountName\" \"first\" \"Timestamp\" \"1\" } \"76561197960266184\" { \"AccountName\" \"active\" \"Timestamp\" \"2\" } }").unwrap();
    let mut manager = super::SteamManager::new();
    manager.steam_dir = Some(steam);
    assert_eq!(
      manager.crosshair_userdata_path().unwrap(),
      root.join("userdata/456/1422450")
    );
    std::fs::write(root.join("config/loginusers.vdf"), "\"users\" {}").unwrap();
    assert!(manager.crosshair_userdata_path().is_err());
  }

  #[test]
  fn parse_manifest_build_id_reads_the_build_line() {
    let manifest = "\"AppState\"
{
	\"appid\"		\"1422450\"
	\"buildid\"		\"20481530\"
}";
    assert_eq!(super::parse_manifest_build_id(manifest), Some(20481530));
  }

  #[test]
  fn parse_manifest_build_id_returns_none_without_a_build_line() {
    assert_eq!(
      super::parse_manifest_build_id(
        "\"AppState\"
{
}"
      ),
      None
    );
  }
}

#[cfg(all(test, target_os = "macos"))]
mod macos_tests {
  use super::*;
  use std::fs;
  use std::path::Path;

  /// A Steam install at `steam` with Deadlock in the separate `library`.
  fn install(steam: &Path, library: &Path) -> (steamlocate::SteamDir, PathBuf) {
    let game = library.join("steamapps/common/Deadlock");
    fs::create_dir_all(&game).unwrap();
    fs::create_dir_all(steam.join("steamapps")).unwrap();
    fs::write(
      steam.join("steamapps/libraryfolders.vdf"),
      format!(
        "\"libraryfolders\" {{ \"0\" {{ \"path\" \"{}\" \"apps\" {{ \"{DEADLOCK_APP_ID}\" \"0\" }} }} }}",
        library.display()
      ),
    )
    .unwrap();
    fs::write(
      library.join(format!("steamapps/appmanifest_{DEADLOCK_APP_ID}.acf")),
      format!(
        "\"AppState\" {{ \"appid\" \"{DEADLOCK_APP_ID}\" \"name\" \"Deadlock\" \"installdir\" \"Deadlock\" }}"
      ),
    )
    .unwrap();
    (steamlocate::SteamDir::from_dir(steam).unwrap(), game)
  }

  #[test]
  fn native_steam_owns_only_the_game_in_its_own_library() {
    let temp = tempfile::tempdir().unwrap();
    let (steam, game) = install(&temp.path().join("Steam"), &temp.path().join("drive"));
    let other_copy = temp.path().join("copy/Deadlock");
    fs::create_dir_all(&other_copy).unwrap();

    let steam_dirs = [steam];
    assert!(native_steam_has_game(&steam_dirs, &game));
    assert!(!native_steam_has_game(&steam_dirs, &other_copy));
  }

  #[test]
  fn steam_in_a_bottle_is_not_native() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("bottle/drive_c/Steam");
    let (steam, game) = install(&root, &root);

    assert_eq!(
      find_game_in(&steam).unwrap().as_deref(),
      Some(game.as_path())
    );
    assert!(!native_steam_has_game(&[steam], &game));
  }

  #[test]
  fn native_launch_names_the_steam_app_and_keeps_the_uri() {
    let request = native_steam_launch_request("steam://run/1422450//-console");

    assert_eq!(request.program(), Path::new("open"));
    assert_eq!(request.launcher_args(), ["-b", "com.valvesoftware.steam"]);
    assert_eq!(request.uri(), "steam://run/1422450//-console");
  }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
  use super::*;
  use std::fs;
  use tempfile::TempDir;

  const DEADLOCK_INSTALL_DIR: &str = "Deadlock";

  fn create_steam_dir(base_path: &Path, has_deadlock: bool) {
    let steamapps_path = base_path.join("steamapps");
    fs::create_dir_all(steamapps_path.join("common")).unwrap();

    let apps_section = if has_deadlock {
      format!("\"{DEADLOCK_APP_ID}\"\t\t\"0\"")
    } else {
      String::new()
    };

    fs::write(
      steamapps_path.join("libraryfolders.vdf"),
      format!(
        "\"libraryfolders\"\n{{\n\t\"0\"\n\t{{\n\t\t\"path\"\t\t\"{}\"\n\t\t\"label\"\t\t\"\"\n\t\t\"contentid\"\t\t\"1\"\n\t\t\"totalsize\"\t\t\"0\"\n\t\t\"apps\"\n\t\t{{\n\t\t\t{}\n\t\t}}\n\t}}\n}}\n",
        base_path.display(),
        apps_section
      ),
    )
    .unwrap();

    if has_deadlock {
      fs::write(
        steamapps_path.join(format!("appmanifest_{DEADLOCK_APP_ID}.acf")),
        format!(
          "\"AppState\"\n{{\n\t\"appid\"\t\t\"{DEADLOCK_APP_ID}\"\n\t\"name\"\t\t\"Deadlock\"\n\t\"installdir\"\t\t\"{DEADLOCK_INSTALL_DIR}\"\n}}\n"
        ),
      )
      .unwrap();

      fs::create_dir_all(steamapps_path.join("common").join(DEADLOCK_INSTALL_DIR)).unwrap();
    }
  }

  fn temp_steam_dir(relative_path: &str, has_deadlock: bool) -> (TempDir, steamlocate::SteamDir) {
    let temp_dir = tempfile::tempdir().unwrap();
    let steam_path = temp_dir.path().join(relative_path);
    create_steam_dir(&steam_path, has_deadlock);

    (
      temp_dir,
      steamlocate::SteamDir::from_dir(&steam_path).unwrap(),
    )
  }

  #[test]
  fn linux_candidates_include_flatpak_data_steam_path() {
    let candidates =
      linux_steam_dir_candidates(Path::new("/home/tester"), Path::new("/home/tester/snap"));

    assert!(
      candidates.contains(&PathBuf::from(
        "/home/tester/.var/app/com.valvesoftware.Steam/data/Steam"
      )),
      "expected Flatpak Steam data path fallback to be included"
    );
    assert!(
      candidates.contains(&PathBuf::from(
        "/home/tester/.var/app/com.valvesoftware.Steam/.local/share/Steam"
      )),
      "expected Flatpak Steam .local/share fallback to be included"
    );
    assert!(
      candidates.contains(&PathBuf::from(
        "/home/tester/.var/app/com.valvesoftware.Steam/.steam/steam"
      )),
      "expected Flatpak Steam .steam/steam fallback to be included"
    );
    assert!(
      candidates.contains(&PathBuf::from(
        "/home/tester/.var/app/com.valvesoftware.Steam/.steam/root"
      )),
      "expected Flatpak Steam .steam/root fallback to be included"
    );
  }

  #[test]
  fn linux_candidates_include_native_and_debian_steam_paths() {
    let candidates =
      linux_steam_dir_candidates(Path::new("/home/tester"), Path::new("/home/tester/snap"));

    for expected in [
      "/home/tester/.local/share/Steam",
      "/home/tester/.steam/steam",
      "/home/tester/.steam/root",
      "/home/tester/.steam/debian-installation",
    ] {
      assert!(
        candidates.contains(&PathBuf::from(expected)),
        "expected native Steam fallback {expected} to be included"
      );
    }
  }

  #[test]
  fn fallback_steam_dirs_find_deadlock_in_every_linux_layout() {
    // Relative candidates double as the layout list, so a new candidate is
    // covered without touching this test.
    for layout in linux_steam_dir_candidates(Path::new(""), Path::new("snap")) {
      let home = tempfile::tempdir().unwrap();
      create_steam_dir(&home.path().join(&layout), true);

      let (_, game_path) = resolve_game_from_steam_dirs(linux_fallback_steam_dirs(
        home.path(),
        &home.path().join("snap"),
      ))
      .unwrap_or_else(|| panic!("expected Deadlock to be found in {}", layout.display()));

      assert!(
        game_path.ends_with(layout.join("steamapps/common").join(DEADLOCK_INSTALL_DIR)),
        "expected {} to resolve inside {}",
        game_path.display(),
        layout.display()
      );
    }
  }

  #[test]
  fn fallback_steam_dirs_scan_a_symlinked_native_install_once() {
    let home = tempfile::tempdir().unwrap();
    let native = home.path().join(".local/share/Steam");
    create_steam_dir(&native, true);
    fs::create_dir_all(home.path().join(".steam")).unwrap();
    for link in [".steam/steam", ".steam/root"] {
      std::os::unix::fs::symlink(&native, home.path().join(link)).unwrap();
    }

    let steam_dirs = linux_fallback_steam_dirs(home.path(), &home.path().join("snap"));

    assert_eq!(steam_dirs.len(), 1);
  }

  #[test]
  fn snap_dir_is_the_parent_of_every_snaps_data() {
    let home = Path::new("/home/tester");

    assert_eq!(linux_snap_dir(home, None), home.join("snap"));
    assert_eq!(
      linux_snap_dir(
        home,
        Some(Path::new("/home/tester/snap/deadlock-mod-manager/x1"))
      ),
      home.join("snap")
    );
  }

  #[test]
  fn fallback_steam_dirs_are_empty_without_a_steam_install() {
    let home = tempfile::tempdir().unwrap();

    assert!(linux_fallback_steam_dirs(home.path(), &home.path().join("snap")).is_empty());
  }

  #[test]
  fn resolve_game_from_steam_dirs_finds_deb_install_behind_empty_flatpak_steam() {
    let (_flatpak_temp_dir, flatpak_steam_dir) =
      temp_steam_dir(".var/app/com.valvesoftware.Steam/.local/share/Steam", false);
    let (_deb_temp_dir, deb_steam_dir) = temp_steam_dir(".steam/debian-installation", true);

    let resolved = resolve_game_from_steam_dirs(vec![flatpak_steam_dir, deb_steam_dir])
      .expect("expected Deadlock to be found in the deb Steam install");

    assert!(
      resolved
        .1
        .ends_with(".steam/debian-installation/steamapps/common/Deadlock")
    );
  }

  #[test]
  fn push_unique_steam_dir_skips_symlinks_to_known_installs() {
    let (temp_dir, steam_dir) = temp_steam_dir(".local/share/Steam", false);
    let link = temp_dir.path().join(".steam/steam");
    fs::create_dir_all(link.parent().unwrap()).unwrap();
    std::os::unix::fs::symlink(steam_dir.path(), &link).unwrap();

    let mut steam_dirs = vec![steam_dir];
    push_unique_steam_dir(
      &mut steam_dirs,
      steamlocate::SteamDir::from_dir(&link).unwrap(),
    );

    assert_eq!(steam_dirs.len(), 1);
  }

  #[test]
  fn resolve_game_from_steam_dirs_finds_deadlock_in_fallback_directory() {
    let (_primary_temp_dir, primary_steam_dir) = temp_steam_dir(".local/share/Steam", false);
    let (_flatpak_temp_dir, flatpak_steam_dir) =
      temp_steam_dir(".var/app/com.valvesoftware.Steam/data/Steam", true);

    let resolved = resolve_game_from_steam_dirs(vec![primary_steam_dir, flatpak_steam_dir])
      .expect("expected Deadlock to be found in fallback Steam directory");

    assert!(
      resolved
        .0
        .path()
        .ends_with(".var/app/com.valvesoftware.Steam/data/Steam")
    );
    assert!(
      resolved
        .1
        .ends_with(".var/app/com.valvesoftware.Steam/data/Steam/steamapps/common/Deadlock")
    );
  }

  #[test]
  fn set_steam_dir_accepts_valid_steam_installation() {
    let (_temp_dir, steam_dir) = temp_steam_dir("Steam", false);
    let steam_path = steam_dir.path().to_path_buf();
    let mut manager = SteamManager::new();

    manager
      .set_steam_dir(steam_path.clone())
      .expect("expected valid Steam directory to be accepted");

    assert_eq!(manager.get_steam_path(), Some(steam_path));
  }

  #[test]
  fn set_steam_dir_rejects_invalid_directory() {
    let temp_dir = tempfile::tempdir().unwrap();
    let mut manager = SteamManager::new();

    let result = manager.set_steam_dir(temp_dir.path().to_path_buf());
    assert!(result.is_err());
  }

  #[test]
  fn resolve_uri_launcher_prefers_the_steam_executable_on_native_linux() {
    let (temp_dir, steam_dir) = temp_steam_dir("Steam", false);
    let steam_sh = steam_dir.path().join("steam.sh");
    fs::write(&steam_sh, "").unwrap();
    let mut manager = SteamManager::new();
    manager
      .set_steam_dir(temp_dir.path().join("Steam"))
      .unwrap();

    let request = manager.linux_uri_launch_request("steam://run/1422450//", LinuxHost::Native);
    assert_eq!(request.program(), steam_sh);
    assert!(!request.uses_portal_timeout());
  }

  #[test]
  fn resolve_uri_launcher_runs_flatpak_steam_inside_its_sandbox() {
    let relative_path = ".var/app/com.valvesoftware.Steam/.local/share/Steam";
    let (temp_dir, steam_dir) = temp_steam_dir(relative_path, false);
    fs::write(steam_dir.path().join("steam.sh"), "").unwrap();
    let mut manager = SteamManager::new();
    manager
      .set_steam_dir(temp_dir.path().join(relative_path))
      .unwrap();

    let request = manager.linux_uri_launch_request("steam://run/1422450//", LinuxHost::Native);
    assert_eq!(request.program(), Path::new("flatpak"));
    assert_eq!(
      request.launcher_args(),
      ["run", "com.valvesoftware.Steam"].map(std::ffi::OsString::from)
    );
    assert!(!request.uses_portal_timeout());
  }

  #[test]
  fn resolve_uri_launcher_falls_back_to_xdg_open_without_a_steam_executable() {
    let manager = SteamManager::new();

    let request = manager.linux_uri_launch_request("steam://run/1422450//", LinuxHost::Native);
    assert_eq!(request.program(), Path::new("xdg-open"));
    assert!(request.uses_portal_timeout());
  }

  #[test]
  fn resolve_uri_launcher_uses_xdg_open_inside_flatpak() {
    let (temp_dir, steam_dir) = temp_steam_dir("Steam", false);
    fs::write(steam_dir.path().join("steam.sh"), "").unwrap();
    let mut manager = SteamManager::new();
    manager
      .set_steam_dir(temp_dir.path().join("Steam"))
      .unwrap();

    let request = manager.linux_uri_launch_request("steam://run/1422450//", LinuxHost::Flatpak);
    assert_eq!(request.program(), Path::new("xdg-open"));
    assert!(request.uses_portal_timeout());
  }

  #[test]
  fn resolve_uri_launcher_skips_the_unpacked_steam_sh_on_nixos() {
    let (temp_dir, steam_dir) = temp_steam_dir("Steam", false);
    fs::write(steam_dir.path().join("steam.sh"), "").unwrap();
    let mut manager = SteamManager::new();
    manager
      .set_steam_dir(temp_dir.path().join("Steam"))
      .unwrap();

    let request = manager.linux_uri_launch_request("steam://run/1422450//", LinuxHost::NixOs);
    assert_eq!(request.program(), Path::new("steam"));
    assert!(!request.uses_portal_timeout());
  }

  #[test]
  fn game_launch_preserves_requested_arguments() {
    let manager = SteamManager::new();
    for args in [
      "",
      "-novid +exec autoexec",
      "-novid -condebug",
      "-condebuglog",
    ] {
      let request = manager.game_launch_request(args).unwrap();
      assert_eq!(request.uri(), format!("steam://run/1422450//{args}"));
    }
  }
}
