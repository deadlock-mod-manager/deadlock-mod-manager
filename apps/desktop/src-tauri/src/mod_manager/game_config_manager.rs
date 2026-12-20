use crate::errors::Error;
use crate::mod_manager::file_permissions::ensure_file_writable;
use crate::mod_manager::filesystem_helper::FileSystemHelper;
use crate::mod_manager::gameinfo::{self, WriteError};
use crate::mod_manager::gameinfo_search_paths::MountMode;
use crate::mod_manager::{gameinfo_search_paths, shard};
use crate::utils;
use log;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

mod managed_mounts;
#[cfg(test)]
mod preservation_tests;

#[cfg(test)]
const MOD_MANAGER_MARKER_START: &str = gameinfo_search_paths::LEGACY_START;
#[cfg(test)]
const MOD_MANAGER_MARKER_END: &str = gameinfo_search_paths::LEGACY_END;

/// Backup metadata for gameinfo.gi files
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameInfoBackup {
  pub original_hash: String,
  pub backup_path: PathBuf,
  pub created_at: u64,
  pub file_size: u64,
  pub is_vanilla: bool,
}

/// Status of gameinfo.gi file
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameInfoStatus {
  pub current_hash: String,
  pub is_modified_by_mod_manager: bool,
  pub is_modified_externally: bool,
  pub backup_exists: bool,
  pub backup_valid: bool,
  pub syntax_valid: bool,
  pub has_mod_paths: bool,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum GameInfoResetSource {
  Api,
  Backup,
}

/// Validation result for gameinfo.gi
#[derive(Debug, Clone)]
pub struct GameInfoValidation {
  pub is_valid: bool,
  pub errors: Vec<String>,
}

/// Manages game configuration files and mod setup
pub struct GameConfigManager {
  filesystem: FileSystemHelper,
  game_setup: bool,
  backups: HashMap<PathBuf, GameInfoBackup>,
  search_paths_revision: u64,
}

impl GameConfigManager {
  pub fn new() -> Self {
    Self {
      filesystem: FileSystemHelper::new(),
      game_setup: false,
      backups: HashMap::new(),
      search_paths_revision: 0,
    }
  }

  /// Calculate SHA-256 hash of a file
  fn calculate_file_hash(&self, file_path: &Path) -> Result<String, Error> {
    use sha2::{Digest, Sha256};

    let content = fs::read(file_path)?;
    let mut hasher = Sha256::new();
    hasher.update(&content);
    let result = hasher.finalize();
    Ok(format!("{:x}", result))
  }

  /// Get current Unix timestamp
  fn current_timestamp(&self) -> u64 {
    SystemTime::now()
      .duration_since(UNIX_EPOCH)
      .unwrap_or_default()
      .as_secs()
  }

  fn inspect_gameinfo(
    game_path: &Path,
    content: &str,
  ) -> Result<gameinfo_search_paths::Inspection, Error> {
    gameinfo_search_paths::inspect(content, || managed_mounts::claims(game_path))
  }

  pub fn has_mod_search_paths(game_path: &Path, content: &str) -> Result<bool, Error> {
    Ok(
      !Self::inspect_gameinfo(game_path, content)?
        .mod_paths
        .is_empty(),
    )
  }

  /// Bind automatic cleanup to the mount state observed after a game exit.
  pub fn cleanup_revision(&self, game_path: &Path) -> Result<Option<u64>, Error> {
    Ok((!self.marker_addons_paths(game_path)?.is_empty()).then_some(self.search_paths_revision))
  }

  pub fn search_paths_revision(&self) -> u64 {
    self.search_paths_revision
  }

  /// Do not remove mounts staged by an operation newer than the observed exit.
  pub fn remove_mod_paths_at_revision(
    &mut self,
    game_path: &Path,
    revision: u64,
  ) -> Result<bool, Error> {
    if revision != self.search_paths_revision {
      return Ok(false);
    }
    self.toggle_mods(game_path, true)?;
    Ok(true)
  }

  /// Validate gameinfo.gi syntax and structure
  pub fn validate_gameinfo_syntax(
    &self,
    gameinfo_path: &Path,
  ) -> Result<GameInfoValidation, Error> {
    if !gameinfo_path.exists() {
      return Ok(GameInfoValidation {
        is_valid: false,
        errors: vec!["gameinfo.gi file not found".to_string()],
      });
    }
    let content = fs::read_to_string(gameinfo_path)?;
    let error = gameinfo_search_paths::validate(&content).err();
    let valid = error.is_none();
    Ok(GameInfoValidation {
      is_valid: valid,
      errors: error.into_iter().map(|error| error.to_string()).collect(),
    })
  }

  /// Get the current status of gameinfo.gi
  pub fn get_gameinfo_status(&mut self, game_path: &Path) -> Result<GameInfoStatus, Error> {
    let gameinfo_path = game_path.join("game").join("citadel").join("gameinfo.gi");

    if !gameinfo_path.exists() {
      return Err(Error::GameConfigParse(
        "gameinfo.gi file not found".to_string(),
      ));
    }

    let current_hash = self.calculate_file_hash(&gameinfo_path)?;
    let content = fs::read_to_string(&gameinfo_path)?;

    // Check if backup exists
    let backup_path = gameinfo_path.with_extension("gi.bak");
    let backup_exists = backup_path.exists();
    let mut backup_valid = false;

    if backup_exists && let Ok(backup_hash) = self.calculate_file_hash(&backup_path) {
      if let Some(backup_info) = self.backups.get(&gameinfo_path) {
        backup_valid = backup_info.original_hash == backup_hash;
      } else {
        // Load backup info if not in memory
        backup_valid = true; // Assume valid if we can read it
      }
    }

    // Settings reports invalid syntax separately from ownership and enabled mounts.
    let (is_modified_by_mod_manager, has_mod_paths, syntax_valid) =
      match gameinfo_search_paths::inspect(&content, || managed_mounts::claims(game_path)) {
        Ok(inspection) => (
          inspection.has_owned_entries,
          !inspection.mod_paths.is_empty(),
          true,
        ),
        Err(Error::GameConfigParse(_)) => (false, false, false),
        Err(error) => return Err(error),
      };

    // Check if file was modified externally
    let mut is_modified_externally = false;
    if let Some(backup_info) = self.backups.get(&gameinfo_path)
      && backup_info.original_hash != current_hash
      && !is_modified_by_mod_manager
    {
      is_modified_externally = true;
    }

    Ok(GameInfoStatus {
      current_hash,
      is_modified_by_mod_manager,
      is_modified_externally,
      backup_exists,
      backup_valid,
      syntax_valid,
      has_mod_paths,
    })
  }

  /// Create a backup of gameinfo.gi if none exists
  pub fn backup_gameinfo(&mut self, game_path: &Path) -> Result<(), Error> {
    let gameinfo_path = game_path.join("game").join("citadel").join("gameinfo.gi");
    let backup_path = gameinfo_path.with_extension("gi.bak");

    if !gameinfo_path.exists() {
      return Err(Error::GameConfigParse(
        "gameinfo.gi file not found".to_string(),
      ));
    }

    // Don't overwrite existing backups
    if backup_path.exists() {
      log::info!("Backup already exists at {backup_path:?}");
      return Ok(());
    }

    // Validate the file before backing it up
    let validation = self.validate_gameinfo_syntax(&gameinfo_path)?;
    if !validation.is_valid {
      log::warn!(
        "Backing up potentially invalid gameinfo.gi: {:?}",
        validation.errors
      );
    }

    log::info!("Creating backup: {backup_path:?}");
    fs::copy(&gameinfo_path, &backup_path)?;

    // Preserve file permissions and metadata
    #[cfg(unix)]
    {
      let metadata = fs::metadata(&gameinfo_path)?;
      let permissions = metadata.permissions();
      fs::set_permissions(&backup_path, permissions)?;
    }

    // Calculate hash and store backup metadata
    let original_hash = self.calculate_file_hash(&gameinfo_path)?;
    let file_size = fs::metadata(&gameinfo_path)?.len();
    let content = fs::read_to_string(&gameinfo_path)?;
    let is_vanilla = match Self::inspect_gameinfo(game_path, &content) {
      Ok(inspection) => !inspection.has_owned_entries,
      Err(_) => false,
    };

    let backup_info = GameInfoBackup {
      original_hash: original_hash.clone(),
      backup_path: backup_path.clone(),
      created_at: self.current_timestamp(),
      file_size,
      is_vanilla,
    };

    self.backups.insert(gameinfo_path, backup_info);
    log::info!("Backup created successfully with hash: {original_hash}");

    Ok(())
  }

  /// Restore a validated backup, retaining a safety copy of the current file.
  pub fn restore_gameinfo_backup(&mut self, game_path: &Path) -> Result<(), Error> {
    let gameinfo_path = game_path.join("game").join("citadel").join("gameinfo.gi");
    let backup_path = gameinfo_path.with_extension("gi.bak");

    if !backup_path.exists() {
      return Err(Error::GameConfigParse(
        "No backup file found to restore from".to_string(),
      ));
    }

    // Validate backup integrity
    if let Some(backup_info) = self.backups.get(&gameinfo_path) {
      let backup_hash = self.calculate_file_hash(&backup_path)?;
      if backup_hash != backup_info.original_hash {
        log::warn!("Backup integrity check failed. Hash mismatch!");
        return Err(Error::GameConfigParse(
          "Backup file integrity check failed".to_string(),
        ));
      }
    }

    // Validate backup syntax before restoring
    let backup_content = fs::read_to_string(&backup_path)?;
    gameinfo_search_paths::validate_reset(&backup_content)?;
    let game_setup = !Self::inspect_gameinfo(game_path, &backup_content)?
      .mod_paths
      .is_empty();

    log::info!("Restoring gameinfo.gi from backup: {backup_path:?}");
    ensure_file_writable(&gameinfo_path)?;
    let current = gameinfo::read(&gameinfo_path)?;
    if let Some(current) = &current {
      Self::keep_gameinfo_copy(&gameinfo_path, current, "pre-restore")?;
    }
    Self::commit_gameinfo(&gameinfo_path, current.as_deref(), &backup_content)?;
    self.search_paths_revision += 1;

    // Verify restoration
    let restored_hash = self.calculate_file_hash(&gameinfo_path)?;
    if let Some(backup_info) = self.backups.get(&gameinfo_path)
      && restored_hash != backup_info.original_hash
    {
      log::error!("Restoration failed. File hash doesn't match backup.");
      return Err(Error::GameConfigParse(
        "File restoration verification failed".to_string(),
      ));
    }

    log::info!("gameinfo.gi restored successfully from backup");
    self.game_setup = game_setup;
    Ok(())
  }

  /// Apply vanilla gameinfo.gi content to the game
  pub fn apply_vanilla_gameinfo(
    &mut self,
    game_path: &Path,
    vanilla_content: String,
  ) -> Result<(), Error> {
    log::info!("Applying vanilla gameinfo.gi content");

    let gameinfo_path = game_path.join("game").join("citadel").join("gameinfo.gi");

    // Validate the downloaded content
    ensure_file_writable(&gameinfo_path)?;
    gameinfo_search_paths::validate_reset(&vanilla_content)?;

    // Preserve the current file even if an older .bak already exists.
    let current = gameinfo::read(&gameinfo_path)?;
    if let Some(current) = &current {
      Self::keep_gameinfo_copy(&gameinfo_path, current, "pre-reset")?;
      let backup_path = gameinfo_path.with_extension("gi.bak");
      if !backup_path.exists() {
        fs::copy(&gameinfo_path, &backup_path)?;
        log::info!("Created backup before vanilla reset: {backup_path:?}");
      }
    }

    // Write the vanilla content
    Self::commit_gameinfo(&gameinfo_path, current.as_deref(), &vanilla_content)?;
    self.search_paths_revision += 1;
    self.game_setup = false;
    self.backups.remove(&gameinfo_path);
    log::info!("Successfully replaced gameinfo.gi with vanilla version");

    // Validate the result
    let status = self.get_gameinfo_status(game_path)?;
    if status.has_mod_paths {
      log::warn!("Warning: File may still contain mod paths after reset");
    }

    if !status.syntax_valid {
      return Err(Error::GameConfigParse(
        "Reset resulted in invalid gameinfo.gi".to_string(),
      ));
    }

    log::info!("Successfully applied vanilla gameinfo.gi");
    Ok(())
  }

  pub fn reset_gameinfo(
    &mut self,
    game_path: &Path,
    downloaded: Result<String, Error>,
  ) -> Result<GameInfoResetSource, Error> {
    match downloaded.and_then(|content| self.apply_vanilla_gameinfo(game_path, content)) {
      Ok(()) => Ok(GameInfoResetSource::Api),
      Err(error) => {
        let backup = game_path.join("game/citadel/gameinfo.gi.bak");
        if !matches!(error, Error::Network(_) | Error::GameConfigParse(_)) || !backup.is_file() {
          return Err(error);
        }
        log::warn!("Vanilla gameinfo download failed; restoring local backup: {error}");
        let current = game_path.join("game/citadel/gameinfo.gi");
        if current.is_file() {
          Self::keep_gameinfo_copy(&current, &fs::read(&current)?, "pre-reset")?;
        }
        self.restore_gameinfo_backup(game_path)?;
        self.toggle_mods(game_path, true)?;
        self
          .backups
          .remove(&game_path.join("game/citadel/gameinfo.gi"));
        Ok(GameInfoResetSource::Backup)
      }
    }
  }

  /// Validate that the current patch was applied correctly
  pub fn validate_gameinfo_patch(
    &self,
    game_path: &Path,
    expected_vanilla: bool,
  ) -> Result<(), Error> {
    let gameinfo_path = game_path.join("game").join("citadel").join("gameinfo.gi");

    if !gameinfo_path.exists() {
      return Err(Error::GameConfigParse(
        "gameinfo.gi file not found".to_string(),
      ));
    }

    let content = fs::read_to_string(&gameinfo_path)?;
    let inspection = Self::inspect_gameinfo(game_path, &content)?;
    let has_mod_paths = !inspection.mod_paths.is_empty();

    // Check if the patch state matches expectations
    if expected_vanilla && has_mod_paths {
      return Err(Error::GameConfigParse(
        "File should be in vanilla state but contains mod paths".to_string(),
      ));
    }

    if !expected_vanilla && !has_mod_paths {
      return Err(Error::GameConfigParse(
        "File should contain mod paths but appears to be vanilla".to_string(),
      ));
    }

    log::info!("gameinfo.gi patch validation successful (vanilla: {expected_vanilla})");
    Ok(())
  }

  /// Open gameinfo.gi file with the system's default editor
  pub fn open_gameinfo_with_editor(&self, game_path: &Path) -> Result<(), Error> {
    let gameinfo_path = game_path.join("game").join("citadel").join("gameinfo.gi");

    if !gameinfo_path.exists() {
      return Err(Error::GameConfigParse(
        "gameinfo.gi file not found".to_string(),
      ));
    }

    log::info!("Opening gameinfo.gi with system editor: {gameinfo_path:?}");
    utils::open_file_with_editor(gameinfo_path.to_string_lossy().as_ref())?;

    Ok(())
  }

  /// Setup the game for mods by creating necessary directories and modifying config
  pub fn setup_game_for_mods(&mut self, game_path: &Path) -> Result<(), Error> {
    if self.game_setup {
      log::info!("Game already setup");
      return Ok(());
    }

    log::info!("Setting up game for mods at: {game_path:?}");

    // Validate game files first
    self.validate_game_files(game_path)?;

    // Create backup before any modifications
    self.backup_gameinfo(game_path)?;

    // Create mods directory: game_path/game/citadel/addons/
    let addons_path = game_path.join("game").join("citadel").join("addons");
    self.filesystem.create_directories(&addons_path)?;
    log::info!("Created addons directory: {addons_path:?}");

    // Setup replays symlink to ensure replays are saved consistently
    if let Err(e) = self.setup_replays_symlink(game_path) {
      log::warn!("Failed to setup replays symlink: {e}");
      // Continue anyway - this is not critical for mod functionality
    }

    // A previous session already wrote the marker block, which may mount a
    // profile folder. Rewriting it would leave only the default addons folder.
    if self.marker_addons_paths(game_path)?.is_empty() {
      let gameinfo_path = game_path.join("game").join("citadel").join("gameinfo.gi");
      self.modify_search_paths(&gameinfo_path, false)?;
    } else {
      log::info!("Keeping the existing mod search paths in gameinfo.gi");
    }

    // Validate the patch was applied correctly
    if let Err(e) = self.validate_gameinfo_patch(game_path, false) {
      log::error!("Mod setup validation failed: {e}");
      return Err(e);
    }

    // Mark game as setup
    self.game_setup = true;
    log::info!("Game setup for mods completed successfully");

    Ok(())
  }

  /// Toggle between modded and vanilla game configuration
  pub fn toggle_mods(&mut self, game_path: &Path, vanilla: bool) -> Result<(), Error> {
    log::info!("Toggling mods: vanilla={vanilla}");

    let gameinfo_path = game_path.join("game").join("citadel").join("gameinfo.gi");

    // Validate file exists and syntax before modification
    let validation = self.validate_gameinfo_syntax(&gameinfo_path)?;
    if !validation.is_valid {
      log::error!("Cannot modify invalid gameinfo.gi: {:?}", validation.errors);
      return Err(Error::GameConfigParse(format!(
        "gameinfo.gi validation failed: {}",
        validation.errors.join(", ")
      )));
    }

    self.modify_search_paths(&gameinfo_path, vanilla)?;
    self.game_setup = !vanilla;

    // Validate the changes were applied correctly
    if let Err(e) = self.validate_gameinfo_patch(game_path, vanilla) {
      log::error!("Toggle validation failed: {e}");
      return Err(e);
    }

    if vanilla {
      log::info!("Game configured for vanilla mode");
    } else {
      log::info!("Game configured for modded mode");
    }

    Ok(())
  }

  /// Modify the search paths in gameinfo.gi
  pub fn modify_search_paths(&mut self, gameinfo_path: &Path, vanilla: bool) -> Result<(), Error> {
    self.write_search_paths(
      gameinfo_path,
      if vanilla {
        MountMode::Disabled
      } else {
        MountMode::Enabled(&[])
      },
      false,
    )
  }

  fn write_search_paths(
    &mut self,
    path: &Path,
    mode: MountMode<'_>,
    deadworks: bool,
  ) -> Result<(), Error> {
    ensure_file_writable(path)?;
    let original = fs::read_to_string(path)?;
    let game_path = path
      .ancestors()
      .nth(3)
      .ok_or_else(|| Error::GameConfigParse("gameinfo.gi has no game directory".into()))?;
    let updated = gameinfo_search_paths::rewrite(
      &original,
      mode,
      deadworks,
      || managed_mounts::claims(game_path),
    )?;
    if updated.content == original {
      // An identical profile/launch request still supersedes pending cleanup.
      self.search_paths_revision += 1;
      return Ok(());
    }
    let backup = path.with_extension("gi.bak");
    if !backup.exists() {
      fs::copy(path, backup)?;
    }
    if !updated.removed_strays.is_empty() {
      log::info!(
        "Removing gameinfo.gi mounts of DMM-managed folders outside DMM's block: {:?}",
        updated.removed_strays
      );
    }
    if updated.migrated_legacy || !updated.removed_strays.is_empty() {
      Self::keep_gameinfo_copy(path, original.as_bytes(), "pre-dmm-migration")?;
    }
    Self::commit_gameinfo(path, Some(original.as_bytes()), &updated.content)?;
    self.search_paths_revision += 1;
    Ok(())
  }

  fn commit_gameinfo(path: &Path, expected: Option<&[u8]>, updated: &str) -> Result<(), Error> {
    gameinfo::commit(path, expected, updated.as_bytes()).map_err(|error| match error {
      WriteError::Changed => Error::FileWriteFailed(error.to_string()),
      WriteError::Io(error) => error.into(),
    })
  }

  fn keep_gameinfo_copy(path: &Path, content: &[u8], purpose: &str) -> Result<(), Error> {
    use sha2::{Digest, Sha256};
    // tempfile passes paths directly to Win32 when persisting. Canonical paths
    // carry the verbatim prefix needed for long game paths and hash-named copies.
    let directory = path
      .parent()
      .unwrap_or_else(|| Path::new("."))
      .canonicalize()?;
    let hash = format!("{:x}", Sha256::digest(content));
    let copy = directory.join(format!("gameinfo.gi.{purpose}-{hash}"));
    if copy.exists() {
      if fs::read(&copy)? != content {
        return Err(Error::GameConfigParse(
          "An existing gameinfo safety copy has different contents".into(),
        ));
      }
      return Ok(());
    }
    let mut staged = tempfile::NamedTempFile::new_in(directory)?;
    staged.write_all(content)?;
    staged
      .persist_noclobber(copy)
      .map_err(|error| error.error)?;
    Ok(())
  }

  /// Setup replays symlink to ensure replays are saved to a consistent location
  ///
  /// When launching modded, replays are saved to citadel/addons/replays/
  /// When launching vanilla, replays are saved to citadel/replays/
  /// This creates a symlink from citadel/replays -> citadel/addons/replays/
  /// so all replays are stored in one place regardless of launch mode.
  pub fn setup_replays_symlink(&self, game_path: &Path) -> Result<(), Error> {
    let citadel_path = game_path.join("game").join("citadel");
    let vanilla_replays_path = citadel_path.join("replays");
    let modded_replays_path = citadel_path.join("addons").join("replays");

    log::info!("Setting up replays symlink");
    log::debug!(
      "Vanilla replays path: {:?}, Modded replays path: {:?}",
      vanilla_replays_path,
      modded_replays_path
    );

    // Ensure the target directory (addons/replays) exists
    self.filesystem.create_directories(&modded_replays_path)?;

    // Check current state of citadel/replays
    if vanilla_replays_path.exists() {
      // First check if both paths already point to the same location
      // This handles both symlinks and Windows junctions correctly
      if self
        .filesystem
        .paths_point_to_same_location(&vanilla_replays_path, &modded_replays_path)
      {
        log::info!("Replays paths already point to the same location");
        return Ok(());
      }

      // Check if it's a symlink pointing elsewhere
      if self.filesystem.is_symlink(&vanilla_replays_path) {
        log::info!(
          "Replays symlink points to wrong location, recreating: {:?}",
          vanilla_replays_path
        );
        self.filesystem.remove_symlink(&vanilla_replays_path)?;
      } else if vanilla_replays_path.is_dir() {
        // It's a regular directory - move contents to modded location and remove it
        log::info!(
          "Moving existing replays from {:?} to {:?}",
          vanilla_replays_path,
          modded_replays_path
        );
        self
          .filesystem
          .move_directory_contents(&vanilla_replays_path, &modded_replays_path)?;

        // Remove the now-empty directory
        fs::remove_dir(&vanilla_replays_path).map_err(|e| {
          Error::Io(std::io::Error::new(
            e.kind(),
            format!(
              "Failed to remove replays directory after moving contents: {}",
              e
            ),
          ))
        })?;
        log::info!("Removed original replays directory");
      } else {
        // It's a file (unlikely but handle it)
        log::warn!(
          "citadel/replays exists but is not a directory, removing: {:?}",
          vanilla_replays_path
        );
        fs::remove_file(&vanilla_replays_path)?;
      }
    }

    // Create the symlink: citadel/replays -> citadel/addons/replays
    self
      .filesystem
      .create_directory_symlink(&modded_replays_path, &vanilla_replays_path)?;

    log::info!("Replays symlink created successfully");
    Ok(())
  }

  /// Check if the game has been set up for mods
  pub fn is_game_setup(&self) -> bool {
    self.game_setup
  }

  /// Deadworks content, or the bootstrap the Deadworks launcher installs, is on
  /// disk, so a server join needs the search paths from
  /// <https://docs.deadworks.net/guides/content-discovery/>.
  fn uses_deadworks(game_path: &Path) -> bool {
    let citadel = game_path.join("game").join("citadel");
    citadel.join("deadworks_addons").is_dir()
      || citadel
        .join("deadworks_mods")
        .join("pak01_dir.vpk")
        .is_file()
  }

  /// `citadel/addons[/...]` paths inside the marker block, in source order.
  /// Returns an empty vec when the markers are absent.
  pub fn marker_addons_paths(&self, game_path: &Path) -> Result<Vec<String>, Error> {
    let path = game_path.join("game/citadel/gameinfo.gi");
    if !path.exists() {
      return Ok(Vec::new());
    }
    Self::inspect_gameinfo(game_path, &fs::read_to_string(path)?)
      .map(|inspection| inspection.mod_paths)
  }

  /// Update gameinfo.gi with complete `citadel/addonsN[/...]` search paths.
  /// The first path has the highest precedence. DMM adds no Deadworks mounts
  /// here, so its UI bootstrap does not load outside Deadworks servers.
  pub fn update_mod_paths(&mut self, game_path: &Path, paths: &[String]) -> Result<(), Error> {
    self.write_mod_paths(game_path, paths, false)
  }

  /// [`Self::update_mod_paths`] for a server join, which also mounts the
  /// Deadworks content on disk.
  pub fn update_server_mod_paths(
    &mut self,
    game_path: &Path,
    paths: &[String],
  ) -> Result<(), Error> {
    self.write_mod_paths(game_path, paths, Self::uses_deadworks(game_path))
  }

  fn write_mod_paths(
    &mut self,
    game_path: &Path,
    paths: &[String],
    deadworks: bool,
  ) -> Result<(), Error> {
    if paths.iter().any(|path| !shard::is_valid_search_path(path)) {
      return Err(Error::InvalidInput(
        "Invalid gameinfo.gi addon search path".into(),
      ));
    }
    if !self.game_setup {
      self.setup_game_for_mods(game_path)?;
    }
    self.write_search_paths(
      &game_path.join("game/citadel/gameinfo.gi"),
      MountMode::Enabled(paths),
      deadworks,
    )?;
    self.game_setup = true;
    Ok(())
  }

  /// Get the paths for game configuration files
  /// Validate that all required game files exist for mod installation
  pub fn validate_game_files(&self, game_path: &Path) -> Result<(), Error> {
    let gameinfo_path = game_path.join("game").join("citadel").join("gameinfo.gi");

    if !gameinfo_path.exists() {
      return Err(Error::GameConfigParse(
        "gameinfo.gi not found. Make sure Deadlock is properly installed.".to_string(),
      ));
    }

    let citadel_dir = game_path.join("game").join("citadel");
    if !citadel_dir.exists() {
      return Err(Error::GameConfigParse(
        "Citadel game directory not found. Make sure Deadlock is properly installed.".to_string(),
      ));
    }

    Ok(())
  }
}

impl Default for GameConfigManager {
  fn default() -> Self {
    Self::new()
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use tempfile::TempDir;

  fn setup_game_dir() -> (TempDir, std::path::PathBuf) {
    let dir = TempDir::new().expect("tempdir");
    let game_path = dir.path().to_path_buf();
    let citadel = game_path.join("game").join("citadel");
    std::fs::create_dir_all(&citadel).expect("create citadel dir");
    (dir, game_path)
  }

  fn write_gameinfo(game_path: &Path, body: &str) {
    let path = game_path.join("game").join("citadel").join("gameinfo.gi");
    std::fs::write(path, body).expect("write gameinfo");
  }

  fn assert_line_endings(content: &str, newline: &str) {
    assert!(content.contains(newline));
    if newline == "\r\n" {
      assert!(!content.replace("\r\n", "").contains(['\r', '\n']));
    } else {
      assert!(!content.contains('\r'));
    }
  }

  fn vanilla_fixture(newline: &str) -> String {
    "\"GameInfo\"\n{\n  // Deadlock \u{2014} configuration\n  FileSystem\n  {\n\t\tSearchPaths\n    {\n      Game_UILanguage citadel_*LANGUAGE*\n      Game_LowViolence citadel_lv\n      Game citadel\n    }\n  }\n}".replace("\n", newline)
  }

  #[test]
  fn malformed_trailing_syntax_never_reaches_the_file_writer() {
    for tail in [" /*", " { }", " [", " [$WIN64 ||]"] {
      for mounted in [false, true] {
        let (_dir, game_path) = setup_game_dir();
        write_gameinfo(&game_path, &vanilla_fixture("\n"));
        let mut manager = GameConfigManager::new();
        if mounted {
          manager.update_mod_paths(&game_path, &[]).unwrap();
        }
        let file = game_path.join("game/citadel/gameinfo.gi");
        let malformed = format!("{}{tail}", fs::read_to_string(&file).unwrap());
        fs::write(&file, &malformed).unwrap();
        let timestamp = fs::metadata(&file).unwrap().modified().unwrap();
        assert!(
          manager.update_mod_paths(&game_path, &[]).is_err(),
          "enabled {tail:?}"
        );
        assert!(
          manager.toggle_mods(&game_path, true).is_err(),
          "cleaned {tail:?}"
        );
        assert!(
          !manager
            .get_gameinfo_status(&game_path)
            .unwrap()
            .syntax_valid
        );
        assert_eq!(fs::read_to_string(&file).unwrap(), malformed);
        assert_eq!(fs::metadata(&file).unwrap().modified().unwrap(), timestamp);
      }
    }
  }

  #[test]
  fn reset_refreshes_setup_after_a_parse_failure_without_restarting() {
    let (_dir, game_path) = setup_game_dir();
    let original = vanilla_fixture("\n");
    write_gameinfo(&game_path, &original);
    let mut manager = GameConfigManager::new();
    let paths = vec!["citadel/addons/profile_test".to_string()];
    manager.update_mod_paths(&game_path, &paths).unwrap();
    assert!(manager.is_game_setup());
    write_gameinfo(&game_path, "broken");
    assert!(matches!(
      manager.update_mod_paths(&game_path, &paths),
      Err(Error::GameConfigParse(_))
    ));
    assert!(
      !manager
        .get_gameinfo_status(&game_path)
        .unwrap()
        .syntax_valid
    );
    assert_eq!(
      manager.reset_gameinfo(&game_path, Ok(original)).unwrap(),
      GameInfoResetSource::Api
    );
    assert!(!manager.is_game_setup());
    let status = manager.get_gameinfo_status(&game_path).unwrap();
    assert!(status.syntax_valid);
    assert!(!status.has_mod_paths);
    assert!(!status.is_modified_externally);
    manager.update_mod_paths(&game_path, &paths).unwrap();
    assert_eq!(manager.marker_addons_paths(&game_path).unwrap(), paths);
  }

  #[test]
  fn readonly_gameinfo_is_rejected_before_writing_and_can_be_repaired() {
    let (_dir, game_path) = setup_game_dir();
    let original = vanilla_fixture("\n");
    write_gameinfo(&game_path, &original);
    let file = game_path.join("game/citadel/gameinfo.gi");
    let mut permissions = fs::metadata(&file).unwrap().permissions();
    permissions.set_readonly(true);
    fs::set_permissions(&file, permissions).unwrap();
    let mut manager = GameConfigManager::new();
    let result = manager.update_mod_paths(&game_path, &[]);
    assert!(matches!(result, Err(Error::ReadOnlyFile(path)) if path == file));
    assert_eq!(fs::read_to_string(&file).unwrap(), original);
    crate::mod_manager::file_permissions::make_file_writable(&game_path, &file).unwrap();
    manager.update_mod_paths(&game_path, &[]).unwrap();
  }

  #[test]
  fn offline_reset_uses_valid_backup_and_refreshes_setup() {
    let (_dir, game_path) = setup_game_dir();
    write_gameinfo(&game_path, &vanilla_fixture("\n"));
    let mut manager = GameConfigManager::new();
    manager.update_mod_paths(&game_path, &[]).unwrap();
    write_gameinfo(&game_path, "corrupted");
    let source = manager
      .reset_gameinfo(&game_path, Err(Error::Network("offline".into())))
      .unwrap();
    assert_eq!(source, GameInfoResetSource::Backup);
    assert!(!manager.is_game_setup());
    let status = manager.get_gameinfo_status(&game_path).unwrap();
    assert!(status.syntax_valid);
    assert!(!status.has_mod_paths);
    assert!(!status.is_modified_externally);
    manager
      .update_mod_paths(&game_path, &["citadel/addons/test".into()])
      .unwrap();
  }

  #[test]
  fn offline_reset_without_backup_or_with_invalid_backup_preserves_the_file() {
    let (_dir, game_path) = setup_game_dir();
    write_gameinfo(&game_path, "corrupted");
    let mut manager = GameConfigManager::new();
    assert!(matches!(
      manager.reset_gameinfo(&game_path, Err(Error::Network("offline".into()))),
      Err(Error::Network(_))
    ));
    fs::write(
      game_path.join("game/citadel/gameinfo.gi.bak"),
      "invalid backup",
    )
    .unwrap();
    assert!(matches!(
      manager.reset_gameinfo(&game_path, Err(Error::Network("offline".into()))),
      Err(Error::GameConfigParse(_))
    ));
    assert_eq!(
      fs::read_to_string(game_path.join("game/citadel/gameinfo.gi")).unwrap(),
      "corrupted"
    );
  }

  #[test]
  fn toggle_mods_preserves_line_endings_and_surrounding_content() {
    for newline in ["\r\n", "\n"] {
      let (_dir, game_path) = setup_game_dir();
      let original = vanilla_fixture(newline);
      write_gameinfo(&game_path, &original);
      let gameinfo_path = game_path.join("game/citadel/gameinfo.gi");
      let prefix = original.split("\t\tSearchPaths").next().unwrap();
      let suffix = format!("{newline}  }}{newline}}}");
      let mut mgr = GameConfigManager::new();
      let mut seen: [Option<String>; 2] = [None, None];

      for vanilla in [false, false, true, false, true] {
        mgr.toggle_mods(&game_path, vanilla).expect("toggle mods");
        let content = fs::read_to_string(&gameinfo_path).expect("read gameinfo");
        // Switching back and forth leaves no stray whitespace lines behind.
        assert_eq!(
          seen[usize::from(vanilla)].get_or_insert_with(|| content.clone()),
          &content
        );
        assert_line_endings(&content, newline);
        assert!(content.starts_with(prefix));
        assert!(content.ends_with(&suffix));
        assert_eq!(content.contains("citadel/addons"), !vanilla);
        assert!(content.contains("Game_UILanguage"));
        assert!(content.contains("Game_LowViolence"));
        assert!(!content.contains("Game_Language"));
      }

      assert_eq!(
        fs::read_to_string(gameinfo_path.with_extension("gi.bak")).unwrap(),
        original
      );
    }
  }

  #[test]
  fn update_mod_paths_preserves_line_endings_across_repeated_updates() {
    for newline in ["\r\n", "\n"] {
      let (_dir, game_path) = setup_game_dir();
      let original = vanilla_fixture(newline);
      write_gameinfo(&game_path, &original);
      let gameinfo_path = game_path.join("game/citadel/gameinfo.gi");
      let paths = vec![
        "citadel/addons/server_new".to_string(),
        "citadel/addons2/profile_default".to_string(),
      ];
      let mut mgr = GameConfigManager::new();
      mgr.game_setup = true;
      let mut first = None;

      for _ in 0..3 {
        mgr
          .update_mod_paths(&game_path, &paths)
          .expect("update paths");
        let content = fs::read_to_string(&gameinfo_path).expect("read gameinfo");
        // The same paths leave the file untouched, not one blank line longer.
        assert_eq!(first.get_or_insert_with(|| content.clone()), &content);
        assert_line_endings(&content, newline);
        assert_eq!(mgr.marker_addons_paths(&game_path).unwrap(), paths);
        assert!(content.contains("Game_UILanguage"));
        assert!(content.contains("Game_LowViolence"));
        assert!(!content.contains("Game_Language"));
        assert!(!content.ends_with('\n'));
      }

      mgr
        .toggle_mods(&game_path, true)
        .expect("return to vanilla");
      assert_line_endings(&fs::read_to_string(&gameinfo_path).unwrap(), newline);
      assert_eq!(
        fs::read_to_string(gameinfo_path.with_extension("gi.bak")).unwrap(),
        original
      );
    }
  }

  #[test]
  fn marker_addons_paths_returns_empty_when_no_file() {
    let (_dir, game_path) = setup_game_dir();
    // Don't create gameinfo.gi at all.
    let mgr = GameConfigManager::new();
    let result = mgr.marker_addons_paths(&game_path).expect("ok");
    assert!(result.is_empty());
  }

  #[test]
  fn marker_addons_paths_returns_empty_without_markers() {
    let (_dir, game_path) = setup_game_dir();
    write_gameinfo(
      &game_path,
      &vanilla_fixture("\n").replace(
        "Game citadel\n",
        "Game citadel/addons\n      Game citadel\n",
      ),
    );
    let mgr = GameConfigManager::new();
    let result = mgr.marker_addons_paths(&game_path).expect("ok");
    assert!(result.is_empty());
  }

  #[test]
  fn marker_addons_paths_parses_single_addon_entry() {
    let (_dir, game_path) = setup_game_dir();
    claim_profiles(&game_path, &["profile_default"]);
    let body = format!(
      "GameInfo\n{{\n FileSystem\n {{\n{start}\n  SearchPaths\n  {{\n  Game  citadel/addons/profile_default\n  Mod  citadel\n  }}\n{end}\n }}\n}}\n",
      start = MOD_MANAGER_MARKER_START,
      end = MOD_MANAGER_MARKER_END,
    );
    write_gameinfo(&game_path, &body);
    let mgr = GameConfigManager::new();
    let result = mgr.marker_addons_paths(&game_path).expect("ok");
    assert_eq!(result, vec!["citadel/addons/profile_default".to_string()]);
  }

  #[test]
  fn marker_addons_paths_parses_multiple_entries_in_order() {
    let (_dir, game_path) = setup_game_dir();
    claim_profiles(&game_path, &["server_xyz", "profile_default"]);
    let body = format!(
      "GameInfo\n{{\n FileSystem\n {{\n{start}\n  SearchPaths\n  {{\n  Game  citadel/addons/server_xyz\n  Game  citadel/addons/profile_default\n  Mod  citadel\n  }}\n{end}\n }}\n}}\n",
      start = MOD_MANAGER_MARKER_START,
      end = MOD_MANAGER_MARKER_END,
    );
    write_gameinfo(&game_path, &body);
    let mgr = GameConfigManager::new();
    let result = mgr.marker_addons_paths(&game_path).expect("ok");
    assert_eq!(
      result,
      vec![
        "citadel/addons/server_xyz".to_string(),
        "citadel/addons/profile_default".to_string(),
      ]
    );
  }

  #[test]
  fn marker_addons_paths_ignores_non_addons_game_lines() {
    let (_dir, game_path) = setup_game_dir();
    claim_profiles(&game_path, &["server_xyz"]);
    let body = format!(
      "GameInfo\n{{\n FileSystem\n {{\n{start}\n  SearchPaths\n  {{\n  Game  citadel\n  Game  citadel/addons/server_xyz\n  }}\n{end}\n }}\n}}\n",
      start = MOD_MANAGER_MARKER_START,
      end = MOD_MANAGER_MARKER_END,
    );
    write_gameinfo(&game_path, &body);
    let mgr = GameConfigManager::new();
    let result = mgr.marker_addons_paths(&game_path).expect("ok");
    assert_eq!(result, vec!["citadel/addons/server_xyz".to_string()]);
  }

  /// Build a minimally valid gameinfo.gi with the mod-manager marker block
  /// containing a stale `server_xxx` Game entry. Used by the integration-style
  /// tests that exercise `update_mod_path_multi` end-to-end without needing
  /// the full Tauri MANAGER plumbing.
  fn claim_profiles(game_path: &Path, folders: &[&str]) {
    for folder in folders {
      let profile = game_path.join("game/citadel/addons").join(folder);
      fs::create_dir_all(&profile).unwrap();
      crate::mod_manager::vpk_manifest::ProfileVpkManifest::default()
        .save(&profile)
        .unwrap();
    }
  }

  fn fixture_gameinfo_with_server_entry(game_path: &Path) -> String {
    claim_profiles(game_path, &["server_stale", "profile_default"]);
    format!(
      r#"
"GameInfo"
{{
  game        "Deadlock"
  title       "Deadlock"
  FileSystem
  {{
{start}

    SearchPaths
    {{
      Game_Language       citadel_*LANGUAGE*
      Game_LowViolence    citadel_lv
      Game                citadel/addons/server_stale
      Game                citadel/addons/profile_default
      Mod                 citadel
      Write               citadel
      Game                citadel
      Mod                 core
      Write               core
      Game                core
    }}
{end}
  }}
}}
"#,
      start = MOD_MANAGER_MARKER_START,
      end = MOD_MANAGER_MARKER_END,
    )
  }

  #[test]
  fn setup_in_a_new_session_keeps_the_profile_search_path() {
    let (_dir, game_path) = setup_game_dir();
    write_gameinfo(&game_path, &vanilla_fixture("\n"));
    let paths = vec!["citadel/addons/profile_test".to_string()];
    GameConfigManager::new()
      .update_mod_paths(&game_path, &paths)
      .unwrap();

    let mut restarted = GameConfigManager::new();
    restarted.setup_game_for_mods(&game_path).unwrap();

    assert!(restarted.is_game_setup());
    assert_eq!(restarted.marker_addons_paths(&game_path).unwrap(), paths);
  }

  #[test]
  fn update_mod_path_multi_replaces_stale_server_with_profile() {
    let (_dir, game_path) = setup_game_dir();
    write_gameinfo(&game_path, &fixture_gameinfo_with_server_entry(&game_path));

    let mut mgr = GameConfigManager::new();
    mgr.game_setup = true; // skip setup_game_for_mods (which expects vanilla layout)

    mgr
      .update_mod_paths(&game_path, &["citadel/addons/profile_default".to_string()])
      .expect("update should succeed");

    let result = mgr.marker_addons_paths(&game_path).expect("read markers");
    assert_eq!(
      result,
      vec!["citadel/addons/profile_default".to_string()],
      "stale server_ entry must be gone after update"
    );
  }

  #[test]
  fn update_mod_paths_migrates_legacy_game_language_key() {
    let (_dir, game_path) = setup_game_dir();
    write_gameinfo(&game_path, &fixture_gameinfo_with_server_entry(&game_path));

    let mut mgr = GameConfigManager::new();
    mgr.game_setup = true;

    mgr
      .update_mod_paths(&game_path, &["citadel/addons".to_string()])
      .expect("update should succeed");

    let content =
      fs::read_to_string(game_path.join("game/citadel/gameinfo.gi")).expect("read gameinfo");
    assert!(!content.contains("Game_Language"));
    assert!(content.lines().any(|line| {
      line
        .split_whitespace()
        .eq(["Game_UILanguage", "citadel_*LANGUAGE*"])
    }));
    assert!(content.contains("Game_LowViolence    citadel_lv"));
  }

  #[test]
  fn update_mod_path_multi_with_layered_server_then_profile() {
    let (_dir, game_path) = setup_game_dir();
    write_gameinfo(&game_path, &fixture_gameinfo_with_server_entry(&game_path));

    let mut mgr = GameConfigManager::new();
    mgr.game_setup = true;

    mgr
      .update_mod_paths(
        &game_path,
        &[
          "citadel/addons/server_new".to_string(),
          "citadel/addons/profile_default".to_string(),
        ],
      )
      .expect("update should succeed");

    let result = mgr.marker_addons_paths(&game_path).expect("read markers");
    assert_eq!(
      result,
      vec![
        "citadel/addons/server_new".to_string(),
        "citadel/addons/profile_default".to_string(),
      ],
      "layered server folder should precede profile folder"
    );
  }

  #[test]
  fn update_mod_path_multi_root_falls_back_when_none() {
    let (_dir, game_path) = setup_game_dir();
    write_gameinfo(&game_path, &fixture_gameinfo_with_server_entry(&game_path));

    let mut mgr = GameConfigManager::new();
    mgr.game_setup = true;

    mgr
      .update_mod_paths(&game_path, &["citadel/addons".to_string()])
      .expect("update should succeed");

    let result = mgr.marker_addons_paths(&game_path).expect("read markers");
    assert_eq!(
      result,
      vec!["citadel/addons".to_string()],
      "None profile must produce a single root addons line"
    );
  }
}
