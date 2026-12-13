use crate::app_runtime::AppHandle;
use crate::errors::Error;
use crate::mod_manager::manager::update_backup::{UPDATE_BACKUP_PREFIX, update_backup_mod_names};
use crate::mod_manager::repair_backup::{REPAIR_BACKUP_PREFIX, restore_repair_backup};
use crate::mod_manager::shard;
use crate::mod_manager::vpk_manifest::ProfileVpkManifest;
use chrono::{Local, TimeZone};
use log;
use serde::{Deserialize, Serialize};
use std::cmp::Reverse;
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Emitter;

#[derive(Default)]
struct BackupStats {
  bytes: u64,
  files: u64,
  vpks: u32,
}

impl BackupStats {
  fn add(&mut self, other: Self) {
    self.bytes += other.bytes;
    self.files += other.files;
    self.vpks += other.vpks;
  }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddonsBackup {
  pub file_name: String,
  pub file_path: String,
  pub created_at: u64,
  pub file_size: u64,
  pub addons_count: u32,
  /// Names of the mods an update backup holds; empty for full backups.
  #[serde(default)]
  pub mod_names: Vec<String>,
}

pub enum RestoreStrategy {
  Replace,
  Merge,
}

impl RestoreStrategy {
  pub fn from_str(s: &str) -> Result<Self, Error> {
    match s.to_lowercase().as_str() {
      "replace" => Ok(RestoreStrategy::Replace),
      "merge" => Ok(RestoreStrategy::Merge),
      _ => Err(Error::InvalidInput(format!(
        "Invalid restore strategy: {s}. Must be 'replace' or 'merge'"
      ))),
    }
  }
}

pub struct AddonsBackupManager {
  game_path: Option<PathBuf>,
  app_handle: Option<AppHandle>,
  repair_directory: Option<PathBuf>,
}

impl AddonsBackupManager {
  pub fn new() -> Self {
    Self {
      game_path: None,
      app_handle: None,
      repair_directory: None,
    }
  }

  pub fn set_app_handle(&mut self, app_handle: AppHandle) {
    self.app_handle = Some(app_handle);
  }

  pub fn set_game_path(&mut self, path: PathBuf) {
    self.game_path = Some(path);
  }

  pub fn set_repair_directory(&mut self, path: PathBuf) {
    self.repair_directory = Some(path);
  }

  /// Create a backup without requiring a mutable reference to self
  /// This is used for async operations where we don't hold locks
  pub fn create_backup_async(
    addons_path: PathBuf,
    backup_dir: PathBuf,
    filename: String,
    app_handle: AppHandle,
  ) -> Result<AddonsBackup, Error> {
    // Emit progress: initializing
    let _ = app_handle.emit(
      "backup-progress",
      serde_json::json!({
        "stage": "initializing",
        "progress": 0,
        "message": "Preparing backup..."
      }),
    );

    if !addons_path.exists() {
      return Err(Error::BackupCreationFailed(
        "Addons folder does not exist".to_string(),
      ));
    }

    // Emit progress: scanning
    let _ = app_handle.emit(
      "backup-progress",
      serde_json::json!({
        "stage": "scanning",
        "progress": 10,
        "message": "Scanning addons folder..."
      }),
    );

    fs::create_dir_all(&backup_dir).map_err(|e| {
      Error::BackupCreationFailed(format!("Failed to create backup directory: {e}"))
    })?;

    let filename = Self::unused_backup_name(&backup_dir, &filename);
    let backup_path = backup_dir.join(&filename);
    // Build into a hidden staging directory and only rename it to the final
    // (listable) name after validation succeeds, so an interrupted or invalid
    // backup can never be listed, restored, deleted, or pruned. The name does
    // not start with `addons-backup-`, so `list_backups` ignores it.
    //
    // Claim the staging directory atomically via exclusive creation and retry
    // under a fresh name on collision. This never removes or reuses an existing
    // directory, so a concurrent backup (which may share the same second-
    // resolution filename) can't have its in-progress staging clobbered, and a
    // stale leftover can't be copied into the new backup.
    let staging_path = {
      let mut attempt = 0u32;
      loop {
        let candidate = backup_dir.join(format!(".{filename}.staging-{attempt}"));
        match fs::create_dir(&candidate) {
          Ok(()) => break candidate,
          Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
            attempt += 1;
            if attempt > 1000 {
              return Err(Error::BackupCreationFailed(
                "Failed to claim a unique backup staging directory".to_string(),
              ));
            }
          }
          Err(e) => {
            return Err(Error::BackupCreationFailed(format!(
              "Failed to create backup folder: {e}"
            )));
          }
        }
      }
    };

    let citadel_path = addons_path.parent().ok_or_else(|| {
      Error::BackupCreationFailed("Addons folder has no parent directory".to_string())
    })?;
    let shard_roots: Vec<PathBuf> = shard::all_shards()
      .map(|index| citadel_path.join(index.root_name()))
      .filter(|path| path.exists())
      .collect();
    let already_invalid = Self::invalid_profiles(citadel_path);

    // Emit progress: copying
    let _ = app_handle.emit(
      "backup-progress",
      serde_json::json!({
        "stage": "copying",
        "progress": 20,
        "message": "Copying addon folders..."
      }),
    );

    let mut stats = BackupStats::default();
    for (index, source_root) in shard_roots.iter().enumerate() {
      let root_name = source_root
        .file_name()
        .ok_or_else(|| Error::BackupCreationFailed("Addon shard root has no name".to_string()))?;
      let copied = Self::copy_tree(source_root, &staging_path.join(root_name)).map_err(|e| {
        let _ = fs::remove_dir_all(&staging_path);
        Error::BackupCreationFailed(format!(
          "Failed to copy addon folder {}: {e}",
          source_root.display()
        ))
      })?;
      stats.add(copied);

      let progress = 20 + (((index + 1) * 70 / shard_roots.len().max(1)) as u32);
      let _ = app_handle.emit(
        "backup-progress",
        serde_json::json!({
          "stage": "copying",
          "progress": progress,
          "message": format!("Copying addon folders... ({}/{})", index + 1, shard_roots.len())
        }),
      );
    }

    if let Err(error) = Self::validate_snapshot(&staging_path, &already_invalid) {
      let _ = fs::remove_dir_all(&staging_path);
      return Err(match error {
        Error::DuplicateVpkOwnership { .. } => error,
        _ => Error::BackupCreationFailed(format!("Created backup is inconsistent: {error}")),
      });
    }

    // Publish the validated snapshot atomically.
    if let Err(error) = fs::rename(&staging_path, &backup_path) {
      let _ = fs::remove_dir_all(&staging_path);
      return Err(Error::BackupCreationFailed(format!(
        "Failed to finalize backup: {error}"
      )));
    }

    // Emit progress: finalizing
    let _ = app_handle.emit(
      "backup-progress",
      serde_json::json!({
        "stage": "finalizing",
        "progress": 90,
        "message": "Finalizing backup..."
      }),
    );

    let created_at = SystemTime::now()
      .duration_since(UNIX_EPOCH)
      .unwrap_or_default()
      .as_secs();

    // Emit completion
    let _ = app_handle.emit(
      "backup-progress",
      serde_json::json!({
        "stage": "completed",
        "progress": 100,
        "message": format!("Backup created successfully: {filename}")
      }),
    );

    log::info!(
      "Backup created successfully: {filename} ({} bytes, {} files, {} VPK files)",
      stats.bytes,
      stats.files,
      stats.vpks
    );

    Ok(AddonsBackup {
      file_name: filename,
      file_path: backup_path.to_string_lossy().to_string(),
      created_at,
      file_size: stats.bytes,
      addons_count: stats.vpks,
      mod_names: Vec::new(),
    })
  }

  pub fn get_addons_path(&self) -> Result<PathBuf, Error> {
    let game_path = self.game_path.as_ref().ok_or(Error::GamePathNotSet)?;
    Ok(game_path.join("game").join("citadel").join("addons"))
  }

  pub fn get_backup_directory(&self) -> Result<PathBuf, Error> {
    let game_path = self.game_path.as_ref().ok_or(Error::GamePathNotSet)?;
    Ok(
      game_path
        .join("game")
        .join("citadel")
        .join("addons-backups"),
    )
  }

  pub fn generate_backup_filename(&self) -> String {
    let now = Local::now();
    format!("addons-backup-{}", now.format("%Y-%m-%d_%H-%M-%S"))
  }

  /// Names only have second resolution, so an update retried right after a
  /// failed one would collide with its backup. Later ones get a `-N` suffix.
  pub(crate) fn unused_backup_name(backup_dir: &Path, filename: &str) -> String {
    let mut name = filename.to_string();
    let mut suffix = 1;
    while backup_dir.join(&name).exists() {
      suffix += 1;
      name = format!("{filename}-{suffix}");
    }
    name
  }

  /// Orders backups `unused_backup_name` made within the same second.
  fn backup_name_suffix(filename: &str) -> u32 {
    Self::backup_name_timestamp(filename)
      .and_then(|rest| rest.get("YYYY-MM-DD_HH-MM-SS".len()..))
      .and_then(|rest| rest.strip_prefix('-'))
      .and_then(|suffix| suffix.parse().ok())
      .unwrap_or(1)
  }

  fn copy_tree(source: &Path, destination: &Path) -> Result<BackupStats, Error> {
    fs::create_dir_all(destination)?;
    let mut stats = BackupStats::default();

    for entry in fs::read_dir(source)? {
      let entry = entry?;
      let source_path = entry.path();
      let entry_name = entry.file_name();
      let entry_name = entry_name.to_string_lossy();
      if entry_name.as_ref() == ".dmm.json.tmp" {
        // A temp manifest with no canonical `.dmm.json` sibling is the only
        // surviving record of this profile's mod ownership (the process crashed
        // between writing the temp file and renaming it into place). Canonicalize
        // it into the backup as `.dmm.json` so restore and validation see it.
        // When `.dmm.json` already exists the temp file is stale and skipped.
        if !source.join(".dmm.json").exists() {
          let destination_path = destination.join(".dmm.json");
          let bytes = fs::copy(&source_path, &destination_path)?;
          stats.bytes += bytes;
          stats.files += 1;
        }
        continue;
      }
      if shard::is_internal_artifact(entry_name.as_ref()) {
        continue;
      }
      let file_type = entry.file_type()?;
      if file_type.is_symlink() {
        log::warn!("Skipping symlink while copying addons backup: {source_path:?}");
        continue;
      }

      let destination_path = destination.join(entry.file_name());
      if file_type.is_dir() {
        stats.add(Self::copy_tree(&source_path, &destination_path)?);
      } else if file_type.is_file() {
        crate::mod_manager::atomic_file::copy(&source_path, &destination_path)?;
        stats.bytes += fs::metadata(&destination_path)?.len();
        stats.files += 1;
        if source_path
          .extension()
          .is_some_and(|extension| extension.eq_ignore_ascii_case("vpk"))
        {
          stats.vpks += 1;
        }
      }
    }

    Ok(stats)
  }

  fn tree_stats(path: &Path) -> std::io::Result<BackupStats> {
    let mut stats = BackupStats::default();
    for entry in fs::read_dir(path)? {
      let entry = entry?;
      let entry_path = entry.path();
      let file_type = entry.file_type()?;
      if file_type.is_symlink() {
        continue;
      }
      if file_type.is_dir() {
        stats.add(Self::tree_stats(&entry_path)?);
      } else if file_type.is_file() {
        stats.bytes += entry.metadata()?.len();
        stats.files += 1;
        if entry_path
          .extension()
          .is_some_and(|extension| extension.eq_ignore_ascii_case("vpk"))
        {
          stats.vpks += 1;
        }
      }
    }
    Ok(stats)
  }

  /// Profiles whose manifest is already inconsistent. A faithful copy keeps
  /// them that way, so they cannot be blamed on the copy.
  fn invalid_profiles(root: &Path) -> BTreeSet<String> {
    ProfileVpkManifest::profile_failures(root)
      .map(|failures| failures.into_keys().collect())
      .unwrap_or_default()
  }

  fn validate_snapshot(root: &Path, already_invalid: &BTreeSet<String>) -> Result<(), Error> {
    let failures = ProfileVpkManifest::profile_failures(root)
      .map_err(|error| Error::BackupRestoreFailed(error.to_string()))?;
    for (profile_folder, error) in failures {
      if already_invalid.contains(&profile_folder) {
        log::warn!(
          "Copying profile {profile_folder:?} as-is; it was already inconsistent: {error}"
        );
        continue;
      }
      return Err(match error {
        Error::DuplicateVpkOwnership { .. } => error,
        _ => Error::BackupRestoreFailed(error.to_string()),
      });
    }
    Ok(())
  }

  fn restore_staged_roots(
    citadel_path: &Path,
    staging_path: &Path,
    staged_roots: &[String],
    remove_current_roots: bool,
  ) -> Vec<String> {
    let mut failures = Vec::new();
    if remove_current_roots {
      for shard_index in shard::all_shards() {
        let current = citadel_path.join(shard_index.root_name());
        if current.exists()
          && let Err(error) = fs::remove_dir_all(&current)
        {
          failures.push(format!("failed to remove {}: {error}", current.display()));
        }
      }
    }

    for root_name in staged_roots.iter().rev() {
      let current = citadel_path.join(root_name);
      let staged = staging_path.join(root_name);
      if staged.exists()
        && let Err(error) = fs::rename(&staged, &current)
      {
        failures.push(format!(
          "failed to restore {} to {}: {error}",
          staged.display(),
          current.display()
        ));
      }
    }
    failures
  }

  /// The part of a full or update backup name that starts with its timestamp.
  fn backup_name_timestamp(filename: &str) -> Option<&str> {
    let without_ext = filename.strip_suffix(".7z").unwrap_or(filename);
    without_ext
      .strip_prefix(UPDATE_BACKUP_PREFIX)
      .or_else(|| without_ext.strip_prefix("addons-backup-"))
  }

  fn parse_backup_filename(&self, filename: &str) -> Option<u64> {
    // Ignores the suffix `unused_backup_name` adds after the timestamp.
    let timestamp = Self::backup_name_timestamp(filename)?.get(.."YYYY-MM-DD_HH-MM-SS".len())?;

    let datetime_str = timestamp.replace('_', " ").replace('-', ":");
    let parts: Vec<&str> = datetime_str.split(' ').collect();
    if parts.len() != 2 {
      return None;
    }

    let date_parts: Vec<&str> = parts[0].split(':').collect();
    let time_parts: Vec<&str> = parts[1].split(':').collect();

    if date_parts.len() != 3 || time_parts.len() != 3 {
      return None;
    }

    let year = date_parts[0].parse::<i32>().ok()?;
    let month = date_parts[1].parse::<u32>().ok()?;
    let day = date_parts[2].parse::<u32>().ok()?;
    let hour = time_parts[0].parse::<u32>().ok()?;
    let minute = time_parts[1].parse::<u32>().ok()?;
    let second = time_parts[2].parse::<u32>().ok()?;

    let naive_date = chrono::NaiveDate::from_ymd_opt(year, month, day)?;
    let naive_time = chrono::NaiveTime::from_hms_opt(hour, minute, second)?;
    let naive_datetime = chrono::NaiveDateTime::new(naive_date, naive_time);

    // Names hold local time, so read them as local time, not as UTC.
    let datetime = Local.from_local_datetime(&naive_datetime).earliest()?;

    Some(datetime.timestamp() as u64)
  }

  pub fn list_backups(&self) -> Result<Vec<AddonsBackup>, Error> {
    let backup_dir = self.get_backup_directory()?;

    let mut backups = Vec::new();
    let mut directories = vec![backup_dir];
    directories.extend(self.repair_directory.clone());
    for directory in directories.into_iter().filter(|path| path.is_dir()) {
      for entry in fs::read_dir(&directory)? {
        let entry = entry?;
        let path = entry.path();

        if path.is_dir()
          && let Some(filename) = path.file_name().and_then(|n| n.to_str())
          && filename.starts_with("addons-backup-")
        {
          let stats = Self::tree_stats(&path).unwrap_or_default();

          let created_at = if let Some(timestamp) = self.parse_backup_filename(filename) {
            timestamp
          } else {
            let metadata = fs::metadata(&path)?;
            metadata
              .created()
              .or_else(|_| metadata.modified())
              .unwrap_or(SystemTime::now())
              .duration_since(UNIX_EPOCH)
              .unwrap_or_default()
              .as_secs()
          };

          backups.push(AddonsBackup {
            file_name: filename.to_string(),
            file_path: path.to_string_lossy().to_string(),
            created_at,
            file_size: stats.bytes,
            addons_count: stats.vpks,
            mod_names: update_backup_mod_names(&path),
          });
        }
      }
    }

    backups.sort_by_key(|backup| {
      Reverse((
        backup.created_at,
        Self::backup_name_suffix(&backup.file_name),
      ))
    });

    log::info!("Found {} backup(s)", backups.len());
    Ok(backups)
  }

  pub fn restore_backup(&self, file_name: &str, strategy: RestoreStrategy) -> Result<(), Error> {
    log::info!(
      "Restoring backup: {file_name} with strategy: {:?}",
      match strategy {
        RestoreStrategy::Replace => "replace",
        RestoreStrategy::Merge => "merge",
      }
    );

    let backup_path = self.resolve_backup_path(file_name)?;

    if !backup_path.exists() {
      return Err(Error::BackupNotFound);
    }

    if file_name.starts_with(REPAIR_BACKUP_PREFIX) {
      return restore_repair_backup(&backup_path, &self.get_addons_path()?);
    }

    let addons_path = self.get_addons_path()?;
    let citadel_path = addons_path.parent().ok_or_else(|| {
      Error::BackupRestoreFailed("Addons folder has no parent directory".to_string())
    })?;
    let is_structured_backup = backup_path.join("addons").is_dir();
    let mut already_invalid = Self::invalid_profiles(citadel_path);
    if is_structured_backup {
      already_invalid.extend(Self::invalid_profiles(&backup_path));
    }
    let staging_path = citadel_path.join(".dmm-restore-staging");
    if staging_path.exists() {
      return Err(Error::BackupRestoreFailed(format!(
        "A previous restore staging directory still exists at {}",
        staging_path.display()
      )));
    }
    fs::create_dir_all(&staging_path).map_err(|error| {
      Error::BackupRestoreFailed(format!(
        "Failed to create restore staging directory: {error}"
      ))
    })?;

    let mut staged_roots = Vec::new();
    for shard_index in shard::all_shards() {
      let root_name = shard_index.root_name();
      let shard_root = citadel_path.join(&root_name);
      if !shard_root.exists() {
        continue;
      }
      if let Err(error) = fs::rename(&shard_root, staging_path.join(&root_name)) {
        let rollback_failures =
          Self::restore_staged_roots(citadel_path, &staging_path, &staged_roots, false);
        let _ = fs::remove_dir(&staging_path);
        if rollback_failures.is_empty() {
          return Err(Error::BackupRestoreFailed(format!(
            "Failed to stage addon folder {}: {error}",
            shard_root.display()
          )));
        }
        return Err(Error::RollbackFailed(format!(
          "Failed to stage addon folder {}: {error}. Failed to restore: {}",
          shard_root.display(),
          rollback_failures.join(", ")
        )));
      }
      staged_roots.push(root_name);
    }

    log::info!("Restoring backup from {backup_path:?} to {addons_path:?}");

    let restore_result = (|| -> Result<(), Error> {
      if matches!(strategy, RestoreStrategy::Merge) {
        for root_name in &staged_roots {
          Self::copy_tree(&staging_path.join(root_name), &citadel_path.join(root_name)).map_err(
            |error| {
              Error::BackupRestoreFailed(format!(
                "Failed to prepare existing addon folder for merge: {error}"
              ))
            },
          )?;
        }
      }

      if is_structured_backup {
        for shard_index in shard::all_shards() {
          let root_name = shard_index.root_name();
          let source = backup_path.join(&root_name);
          if source.exists() {
            Self::copy_tree(&source, &citadel_path.join(root_name)).map_err(|error| {
              Error::BackupRestoreFailed(format!("Failed to restore addon folder: {error}"))
            })?;
          }
        }
      } else {
        Self::copy_tree(&backup_path, &addons_path).map_err(|error| {
          Error::BackupRestoreFailed(format!("Failed to restore legacy addon backup: {error}"))
        })?;
      }

      Self::validate_snapshot(citadel_path, &already_invalid)
    })();

    if let Err(error) = restore_result {
      let rollback_failures =
        Self::restore_staged_roots(citadel_path, &staging_path, &staged_roots, true);
      let _ = fs::remove_dir_all(&staging_path);
      if rollback_failures.is_empty() {
        return Err(error);
      }
      return Err(Error::RollbackFailed(format!(
        "Restore failed: {error}. Failed to restore previous addon folders: {}",
        rollback_failures.join(", ")
      )));
    }

    // The restore is already committed: the backup roots are active and the
    // old roots only survive as leftovers in the staging dir. Removing them is
    // best-effort cleanup and must never turn a successful restore into a
    // failure.
    if let Err(error) = fs::remove_dir_all(&staging_path) {
      log::warn!(
        "Backup restored successfully, but failed to remove restore staging directory {}: {error}",
        staging_path.display()
      );
    }

    log::info!("Backup restored successfully");
    Ok(())
  }

  pub fn delete_backup(&self, file_name: &str) -> Result<(), Error> {
    log::info!("Deleting backup: {file_name}");

    let backup_path = self.resolve_backup_path(file_name)?;

    if !backup_path.exists() {
      return Err(Error::BackupNotFound);
    }

    // Remove the entire backup directory
    fs::remove_dir_all(&backup_path)
      .map_err(|e| Error::BackupRestoreFailed(format!("Failed to delete backup directory: {e}")))?;

    log::info!("Backup deleted successfully");
    Ok(())
  }

  /// Keeps the newest `max_count` full backups and, separately, the newest
  /// `max_count` update backups, so small per-mod backups never push out a
  /// full one.
  pub fn prune_old_backups(&self, max_count: u32) -> Result<u32, Error> {
    if max_count == 0 {
      return Ok(0);
    }

    let (update_backups, full_backups): (Vec<_>, Vec<_>) = self
      .list_backups()?
      .into_iter()
      .filter(|backup| !backup.file_name.starts_with(REPAIR_BACKUP_PREFIX))
      .partition(|backup| backup.file_name.starts_with(UPDATE_BACKUP_PREFIX));
    let to_remove = [update_backups, full_backups]
      .into_iter()
      .flat_map(|backups| backups.into_iter().skip(max_count as usize));
    let mut pruned = 0u32;

    for backup in to_remove {
      match self.delete_backup(&backup.file_name) {
        Ok(()) => {
          log::info!("Pruned old backup: {}", backup.file_name);
          pruned += 1;
        }
        Err(e) => {
          log::error!("Failed to prune backup {}: {:?}", backup.file_name, e);
        }
      }
    }

    log::info!("Pruned {pruned} old backup(s), kept {max_count} of each kind");
    Ok(pruned)
  }

  pub fn get_backup_info(&self, file_name: &str) -> Result<AddonsBackup, Error> {
    let backup_path = self.resolve_backup_path(file_name)?;

    if !backup_path.exists() {
      return Err(Error::BackupNotFound);
    }

    let metadata = fs::metadata(&backup_path)?;
    let stats = Self::tree_stats(&backup_path)?;

    let created_at = if let Some(timestamp) = self.parse_backup_filename(file_name) {
      timestamp
    } else {
      metadata
        .created()
        .or_else(|_| metadata.modified())
        .unwrap_or(SystemTime::now())
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
    };

    Ok(AddonsBackup {
      file_name: file_name.to_string(),
      file_path: backup_path.to_string_lossy().to_string(),
      created_at,
      file_size: stats.bytes,
      addons_count: stats.vpks,
      mod_names: update_backup_mod_names(&backup_path),
    })
  }

  pub(crate) fn resolve_backup_path(&self, file_name: &str) -> Result<PathBuf, Error> {
    if !file_name.starts_with("addons-backup-")
      || file_name.contains("..")
      || file_name.contains('/')
      || file_name.contains('\\')
    {
      return Err(Error::InvalidInput(
        "Invalid addons backup name".to_string(),
      ));
    }
    let directory = if file_name.starts_with(REPAIR_BACKUP_PREFIX) {
      self
        .repair_directory
        .as_ref()
        .ok_or(Error::AppHandleNotInitialized)?
        .clone()
    } else {
      self.get_backup_directory()?
    };
    Ok(directory.join(file_name))
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::mod_manager::shard::ShardIndex;

  fn write(path: &Path, contents: &[u8]) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, contents).unwrap();
  }

  /// A sharded profile spans sibling `addons`/`addonsN` roots, so a backup that
  /// only walked `addons` would silently drop every overflow mod.
  fn sharded_citadel(temp: &tempfile::TempDir) -> PathBuf {
    let citadel = temp.path().join("citadel");
    let profile = "profile_x";

    let mut manifest = ProfileVpkManifest::default();
    manifest.mark_enabled(
      "on_base",
      vec!["pak01_dir.vpk".to_string()],
      vec!["base.vpk".to_string()],
      Some(0),
      ShardIndex::FIRST,
    );
    manifest.mark_enabled(
      "on_shard_two",
      vec!["pak01_dir.vpk".to_string()],
      vec!["overflow.vpk".to_string()],
      Some(1),
      ShardIndex::new(2).unwrap(),
    );
    let base = citadel.join("addons").join(profile);
    fs::create_dir_all(&base).unwrap();
    manifest.save(&base).unwrap();

    write(&base.join("pak01_dir.vpk"), b"base vpk");
    write(&base.join("some_mod_disabled.vpk"), b"disabled vpk");
    write(
      &citadel.join("addons2").join(profile).join("pak01_dir.vpk"),
      b"overflow vpk",
    );
    citadel
  }

  fn copy_all_shards(citadel: &Path, destination: &Path) -> BackupStats {
    let mut stats = BackupStats::default();
    for root_name in shard::all_shards().map(|index| index.root_name()) {
      let source = citadel.join(&root_name);
      if source.exists() {
        stats.add(AddonsBackupManager::copy_tree(&source, &destination.join(&root_name)).unwrap());
      }
    }
    stats
  }

  #[test]
  fn backup_captures_every_shard_and_validates() {
    let temp = tempfile::tempdir().unwrap();
    let citadel = sharded_citadel(&temp);
    let snapshot = temp.path().join("snapshot");

    let stats = copy_all_shards(&citadel, &snapshot);

    assert_eq!(stats.vpks, 3);
    assert_eq!(
      fs::read(snapshot.join("addons/profile_x/pak01_dir.vpk")).unwrap(),
      b"base vpk"
    );
    assert_eq!(
      fs::read(snapshot.join("addons2/profile_x/pak01_dir.vpk")).unwrap(),
      b"overflow vpk"
    );
    assert!(
      snapshot
        .join("addons/profile_x/some_mod_disabled.vpk")
        .is_file()
    );

    // The snapshot must satisfy the same check restore runs against it.
    AddonsBackupManager::validate_snapshot(&snapshot, &BTreeSet::new()).unwrap();
  }

  /// A backup that captured a shard root but not the files a manifest points at
  /// would restore a broken profile, so validation has to reject it.
  #[test]
  fn validation_rejects_a_snapshot_missing_an_overflow_shard() {
    let temp = tempfile::tempdir().unwrap();
    let citadel = sharded_citadel(&temp);
    let snapshot = temp.path().join("snapshot");

    AddonsBackupManager::copy_tree(&citadel.join("addons"), &snapshot.join("addons")).unwrap();

    let error = AddonsBackupManager::validate_snapshot(&snapshot, &BTreeSet::new()).unwrap_err();
    assert!(error.to_string().contains("references missing VPKs"));
  }

  /// The update dialog names the conflicting mods only when the ownership
  /// error reaches it intact, so validation must not flatten it to a string.
  #[test]
  fn validation_keeps_duplicate_ownership_structured() {
    let temp = tempfile::tempdir().unwrap();
    let snapshot = temp.path().join("snapshot");
    let profile = snapshot.join("addons");
    write(&profile.join("pak02_dir.vpk"), b"vpk");
    let mut manifest = ProfileVpkManifest::default();
    for id in ["661996", "snd-86793"] {
      manifest.mark_enabled(
        id,
        vec!["pak02_dir.vpk".to_string()],
        vec![],
        Some(0),
        ShardIndex::FIRST,
      );
    }
    manifest.save(&profile).unwrap();

    let error = AddonsBackupManager::validate_snapshot(&snapshot, &BTreeSet::new()).unwrap_err();
    assert!(matches!(error, Error::DuplicateVpkOwnership { .. }));

    // Already broken before the copy, so the copy is faithful, not inconsistent.
    AddonsBackupManager::validate_snapshot(&snapshot, &BTreeSet::from([String::new()])).unwrap();
  }

  /// In-progress staging directories belong to an interrupted operation, not to
  /// the user's addons; restoring them would resurrect a half-finished move.
  #[test]
  fn backup_skips_internal_staging_artifacts() {
    let temp = tempfile::tempdir().unwrap();
    let citadel = sharded_citadel(&temp);
    let base = citadel.join("addons").join("profile_x");
    write(
      &base.join(".dmm-reorder").join("s1__pak01_dir.vpk.pending"),
      b"staged",
    );
    write(
      &base.join(".dmm-clear").join("s1__pak02_dir.vpk.pending"),
      b"staged",
    );
    write(
      &base
        .join(".dmm-update-123")
        .join("s1__pak03_dir.vpk.pending"),
      b"staged",
    );
    let snapshot = temp.path().join("snapshot");

    copy_all_shards(&citadel, &snapshot);

    let restored = snapshot.join("addons").join("profile_x");
    assert!(!restored.join(".dmm-reorder").exists());
    assert!(!restored.join(".dmm-clear").exists());
    assert!(!restored.join(".dmm-update-123").exists());
    assert!(restored.join("pak01_dir.vpk").is_file());
  }

  /// A crash between writing the temp manifest and renaming it leaves the temp
  /// file as the only record of shard ownership; the backup must keep it.
  #[test]
  fn backup_canonicalizes_an_orphaned_temp_manifest() {
    let temp = tempfile::tempdir().unwrap();
    let citadel = temp.path().join("citadel");
    let base = citadel.join("addons").join("profile_x");
    let mut manifest = ProfileVpkManifest::default();
    manifest.mark_enabled(
      "123",
      vec!["pak01_dir.vpk".to_string()],
      vec!["m.vpk".to_string()],
      Some(0),
      ShardIndex::FIRST,
    );
    fs::create_dir_all(&base).unwrap();
    write(
      &base.join(".dmm.json.tmp"),
      serde_json::to_string(&manifest).unwrap().as_bytes(),
    );
    write(&base.join("pak01_dir.vpk"), b"vpk");
    let snapshot = temp.path().join("snapshot");

    AddonsBackupManager::copy_tree(&citadel.join("addons"), &snapshot.join("addons")).unwrap();

    let restored = snapshot.join("addons").join("profile_x");
    assert!(restored.join(".dmm.json").is_file());
    assert!(!restored.join(".dmm.json.tmp").exists());
    AddonsBackupManager::validate_snapshot(&snapshot, &BTreeSet::new()).unwrap();
  }

  /// Retrying an update within the same second used to fail with "Backup
  /// already exists".
  #[test]
  fn backups_in_the_same_second_get_distinct_names() {
    let temp = tempfile::tempdir().unwrap();
    let name = "addons-backup-2026-10-16_15-16-06";
    assert_eq!(
      AddonsBackupManager::unused_backup_name(temp.path(), name),
      name
    );

    fs::create_dir(temp.path().join(name)).unwrap();
    fs::create_dir(temp.path().join(format!("{name}-2"))).unwrap();
    let next = AddonsBackupManager::unused_backup_name(temp.path(), name);
    assert_eq!(next, format!("{name}-3"));

    let manager = AddonsBackupManager::new();
    assert_eq!(
      manager.parse_backup_filename(&next),
      manager.parse_backup_filename(name)
    );
    assert!(manager.parse_backup_filename(name).is_some());
  }

  /// Five one-mod updates used to delete five full backups (#1076).
  #[test]
  fn update_backups_and_full_backups_are_pruned_separately() {
    let temp = tempfile::tempdir().unwrap();
    let mut manager = AddonsBackupManager::new();
    manager.set_game_path(temp.path().to_path_buf());
    let backup_dir = manager.get_backup_directory().unwrap();
    for minute in 0..3 {
      fs::create_dir_all(backup_dir.join(format!("addons-backup-2026-10-16_15-0{minute}-00")))
        .unwrap();
      fs::create_dir_all(
        backup_dir.join(format!("{UPDATE_BACKUP_PREFIX}2026-10-16_16-0{minute}-00")),
      )
      .unwrap();
    }

    assert_eq!(manager.prune_old_backups(2).unwrap(), 2);

    let mut names: Vec<_> = manager
      .list_backups()
      .unwrap()
      .into_iter()
      .map(|backup| backup.file_name)
      .collect();
    names.sort();
    assert_eq!(
      names,
      [
        "addons-backup-2026-10-16_15-01-00".to_string(),
        "addons-backup-2026-10-16_15-02-00".to_string(),
        format!("{UPDATE_BACKUP_PREFIX}2026-10-16_16-01-00"),
        format!("{UPDATE_BACKUP_PREFIX}2026-10-16_16-02-00"),
      ]
    );
  }

  #[test]
  fn backup_names_are_read_as_local_time() {
    let manager = AddonsBackupManager::new();
    let expected = Local
      .with_ymd_and_hms(2026, 10, 28, 17, 0, 28)
      .unwrap()
      .timestamp() as u64;
    for name in [
      "addons-backup-2026-10-28_17-00-28".to_string(),
      format!("{UPDATE_BACKUP_PREFIX}2026-10-28_17-00-28"),
    ] {
      assert_eq!(manager.parse_backup_filename(&name), Some(expected));
    }
  }

  #[test]
  fn same_second_backups_list_newest_first() {
    let temp = tempfile::tempdir().unwrap();
    let mut manager = AddonsBackupManager::new();
    manager.set_game_path(temp.path().to_path_buf());
    let backup_dir = manager.get_backup_directory().unwrap();
    let name = "addons-backup-2026-10-16_15-16-06";
    for file_name in [format!("{name}-10"), name.to_string(), format!("{name}-2")] {
      fs::create_dir_all(backup_dir.join(file_name)).unwrap();
    }
    let names: Vec<_> = manager
      .list_backups()
      .unwrap()
      .into_iter()
      .map(|backup| backup.file_name)
      .collect();
    assert_eq!(
      names,
      [format!("{name}-10"), format!("{name}-2"), name.to_string()]
    );
  }
}
