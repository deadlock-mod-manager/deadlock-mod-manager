use super::model_conflict_switch::ConflictPolicy;
use super::*;
use crate::mod_manager::mods_store::SKIN_SET_PREFIX;
use crate::mod_manager::paks;

impl ModManager {
  pub fn install_mod(
    &mut self,
    deadlock_mod: Mod,
    profile_folder: Option<String>,
  ) -> Result<Mod, Error> {
    self.install_mod_resolving_conflicts(deadlock_mod, profile_folder, &[], &[], None)
  }

  /// Mods in `same_hero` conflict on any shared file instead of only models.
  /// `kept_choices` are what purging the mod returned, when this install
  /// reinstalls it.
  pub fn install_mod_resolving_conflicts(
    &mut self,
    deadlock_mod: Mod,
    profile_folder: Option<String>,
    confirmed_conflicts: &[String],
    same_hero: &[String],
    kept_choices: Option<KeptChoices>,
  ) -> Result<Mod, Error> {
    self.install_mod_with_conflict_policy(
      deadlock_mod,
      profile_folder,
      ConflictPolicy::Replace(confirmed_conflicts),
      same_hero,
      kept_choices,
    )
  }

  pub fn install_mod_allowing_conflicts(
    &mut self,
    deadlock_mod: Mod,
    profile_folder: Option<String>,
    allowed_conflicts: &[String],
    same_hero: &[String],
    kept_choices: Option<KeptChoices>,
  ) -> Result<Mod, Error> {
    self.install_mod_with_conflict_policy(
      deadlock_mod,
      profile_folder,
      ConflictPolicy::Allow(allowed_conflicts),
      same_hero,
      kept_choices,
    )
  }

  pub fn install_mod_for_bisect(
    &mut self,
    deadlock_mod: Mod,
    profile_folder: Option<String>,
    original_enabled: &[String],
  ) -> Result<Mod, Error> {
    self.install_mod_with_conflict_policy(
      deadlock_mod,
      profile_folder,
      ConflictPolicy::RestoreBisect(original_enabled),
      &[],
      None,
    )
  }

  fn install_mod_with_conflict_policy(
    &mut self,
    mut deadlock_mod: Mod,
    profile_folder: Option<String>,
    conflict_policy: ConflictPolicy<'_>,
    same_hero: &[String],
    kept_choices: Option<KeptChoices>,
  ) -> Result<Mod, Error> {
    #[cfg(feature = "plugins")]
    let observation = crate::external_plugins::events::ModInstallObservation::start(
      &deadlock_mod.id,
      profile_folder.as_deref(),
    );
    log::info!(
      "Starting installation (enable) of mod: {} (profile: {profile_folder:?})",
      deadlock_mod.name,
    );

    if !self.config_manager.is_game_setup() {
      log::info!("Setting up game for mods...");
      self.setup_game_for_mods()?;
    }

    let addons_path = self.get_addons_path(profile_folder.as_deref())?;
    crate::mod_manager::file_permissions::prepare_profile_for_write(&addons_path)?;

    // A mod folder whose archives were cleaned up reads as an empty tree. It
    // selects nothing, so it counts as no tree: the mod keeps its disabled file
    // order and gets a tree rebuilt from the VPKs it re-enables.
    deadlock_mod.file_tree.take_if(|tree| tree.files.is_empty());

    // Find prefixed VPKs in addons (mod is downloaded but not enabled)
    let mut prefixed_vpks = self
      .vpk_manager
      .find_prefixed_vpks(&addons_path, &deadlock_mod.id)?;

    // Local and interchange imports retain their VPKs even if another manager
    // moves or removes the profile's copies.
    if prefixed_vpks.is_empty() {
      Self::ensure_safe_mod_id(&deadlock_mod.id)?;
      let local_files_dir = self
        .get_mods_store_path()?
        .join(&deadlock_mod.id)
        .join("files");

      if local_files_dir.exists() {
        log::info!(
          "No prefixed VPKs found for mod {}, restoring from {:?}",
          deadlock_mod.id,
          local_files_dir
        );
        prefixed_vpks = self.vpk_manager.copy_vpks_with_prefix(
          &local_files_dir,
          &addons_path,
          &deadlock_mod.id,
          deadlock_mod.file_tree.as_ref(),
        )?;
      }
    }

    if let Some(tree) = deadlock_mod.file_tree.as_mut() {
      *tree = paks::tidy_selection(tree, |file| {
        let placed = addons_path.join(format!("{}_{}", deadlock_mod.id, file.name));
        Some(std::fs::metadata(placed).ok()?.len())
      });
      let selected: HashSet<&str> = tree
        .files
        .iter()
        .filter(|file| file.is_selected)
        .map(|file| file.name.as_str())
        .collect();
      let prefix = format!("{}_", deadlock_mod.id);
      prefixed_vpks.retain(|name| {
        name
          .strip_prefix(&prefix)
          .is_some_and(|name| selected.contains(name))
      });
      if prefixed_vpks.len() != selected.len() {
        return Err(Error::ModFileNotFound);
      }
      tree.sort_in_load_order(&mut prefixed_vpks, |name| {
        name.strip_prefix(&prefix).unwrap_or(name)
      });
    }

    if prefixed_vpks.is_empty() {
      log::error!("No prefixed VPKs found for mod {}", deadlock_mod.id);
      return Err(Error::ModFileNotFound);
    }

    log::info!("Found {} prefixed VPKs, enabling them", prefixed_vpks.len());

    let mut manifest = ProfileVpkManifest::open_for_write(&addons_path)?;
    // Without a file tree, a re-enabled mod keeps the file order it had when
    // it was disabled instead of the directory's alphabetical order.
    if deadlock_mod.file_tree.is_none()
      && let Some(entry) = manifest.mods.get(&deadlock_mod.id)
    {
      prefixed_vpks.sort_by_key(|name| {
        entry
          .disabled_vpks
          .iter()
          .position(|disabled| disabled == name)
          .unwrap_or(usize::MAX)
      });
    }
    // A re-enabled or reinstalled mod returns to its recorded place in the load
    // order. Without it, the mod would stay in the last shard until an
    // unrelated reorder moved it back and shifted every mod after it.
    if deadlock_mod.install_order.is_none() {
      deadlock_mod.install_order = kept_choices.and_then(|kept| kept.order).or_else(|| {
        manifest
          .mods
          .get(&deadlock_mod.id)
          .and_then(|entry| entry.order)
      });
    }
    let conflicts = crate::mod_manager::conflicts::activation_conflicts(
      &addons_path,
      &manifest,
      &deadlock_mod.id,
      &prefixed_vpks,
      same_hero,
    )?;
    let conflicts = conflict_policy.conflicts_to_disable(&deadlock_mod.id, conflicts)?;
    let conflict_switch = super::model_conflict_switch::disable_conflicts(
      &self.vpk_manager,
      &addons_path,
      &mut manifest,
      &conflicts,
    )?;
    let target_shard = match Self::choose_shard_for(&addons_path, None, prefixed_vpks.len() as u32)
    {
      Ok(shard) => shard,
      Err(error) => return Err(conflict_switch.rollback(error)),
    };
    let enabled_dir = addons_path.shard_dir(target_shard);

    let installed_vpks = match self.vpk_manager.enable_vpks_in(
      &addons_path,
      &enabled_dir,
      &deadlock_mod.id,
      &prefixed_vpks,
    ) {
      Ok(vpks) => vpks,
      Err(error) => return Err(conflict_switch.rollback(error)),
    };

    deadlock_mod.installed_vpks = installed_vpks;
    deadlock_mod.original_vpk_names = prefixed_vpks
      .iter()
      .map(|name| {
        name
          .strip_prefix(&format!("{}_", deadlock_mod.id))
          .unwrap_or(name)
          .to_string()
      })
      .collect();

    if deadlock_mod.file_tree.is_none() && !deadlock_mod.original_vpk_names.is_empty() {
      let files: Vec<ModFile> = deadlock_mod
        .original_vpk_names
        .iter()
        .map(|name| ModFile {
          name: name.clone(),
          path: name.clone(),
          size: 0,
          is_selected: true,
          archive_name: String::new(),
        })
        .collect();
      let total_files = files.len();
      deadlock_mod.file_tree = Some(ModFileTree {
        files,
        total_files,
        has_multiple_files: total_files > 1,
      });
    }

    manifest.mark_enabled(
      &deadlock_mod.id,
      deadlock_mod.installed_vpks.clone(),
      deadlock_mod.original_vpk_names.clone(),
      deadlock_mod.install_order,
      target_shard,
    );
    if let Some(kept) = kept_choices
      && let Some(entry) = manifest.mods.get_mut(&deadlock_mod.id)
    {
      kept.restore_to(entry);
    }
    if let Err(save_error) = manifest.save(&addons_path) {
      let rollback = self.vpk_manager.disable_vpks_in(
        &enabled_dir,
        &addons_path,
        &deadlock_mod.id,
        &deadlock_mod.installed_vpks,
        &deadlock_mod.original_vpk_names,
        MissingVpkPolicy::Strict,
      );
      let error = match rollback {
        Ok(_) => save_error,
        Err(rollback_error) => Error::RollbackFailed(format!(
          "Failed to save manifest: {save_error}. Failed to disable newly enabled VPKs: {rollback_error}"
        )),
      };
      return Err(conflict_switch.rollback(error));
    }

    conflict_switch.commit();
    for id in &conflicts {
      if let Some(mut disabled) = self.mod_repository.get_mod(id).cloned() {
        disabled.installed_vpks.clear();
        self.mod_repository.add_mod(disabled);
      }
    }

    log::info!("Adding mod to managed mods list");
    self.mod_repository.add_mod(deadlock_mod.clone());

    // If the mod has an install order, trigger a reorder to maintain correct
    // sequence. The install itself is already committed above, so a reorder
    // failure must not be reported as an install failure; keep the enabled mod
    // and just log a warning.
    if deadlock_mod.install_order.is_some() {
      log::info!("Mod has install order, triggering reorder to maintain sequence");
      match self.reorder_all_mods_for_profile(profile_folder.clone()) {
        Ok(()) => match ProfileVpkManifest::load(&addons_path) {
          Ok(reordered_manifest) => {
            if let Some(entry) = reordered_manifest.mods.get(&deadlock_mod.id) {
              deadlock_mod.installed_vpks = entry.current_vpks.clone();
              self.mod_repository.add_mod(deadlock_mod.clone());
            }
          }
          Err(error) => {
            log::warn!(
              "Mod {} installed and reordered, but the updated manifest could not be reloaded: {error}",
              deadlock_mod.id
            );
          }
        },
        Err(e) => {
          log::warn!(
            "Mod {} installed successfully but post-install reorder failed: {e}",
            deadlock_mod.id
          );
        }
      }
    }

    self.invalidate_localization_overlay(profile_folder.as_deref());
    log::info!("Mod installation (enable) completed successfully");
    #[cfg(feature = "plugins")]
    observation.complete();
    Ok(deadlock_mod)
  }

  pub fn uninstall_mod(
    &mut self,
    mod_id: String,
    vpks: Vec<String>,
    profile_folder: Option<String>,
  ) -> Result<(), Error> {
    log::info!("Uninstalling (disabling) mod: {mod_id} (profile: {profile_folder:?})");

    let addons_path = self.get_addons_path(profile_folder.as_deref())?;

    if !addons_path.exists() {
      return Err(Error::GamePathNotSet);
    }

    let mut manifest = ProfileVpkManifest::open_for_write(&addons_path)?;
    let manifest_entry = manifest.mods.get(&mod_id).cloned();

    let (installed_vpks, original_vpk_names) = if let Some(entry) = manifest_entry.as_ref()
      && !entry.current_vpks.is_empty()
    {
      log::info!("Using manifest VPK state for mod {mod_id}");
      (
        entry.current_vpks.clone(),
        if entry.original_vpk_names.is_empty() {
          entry.current_vpks.clone()
        } else {
          entry.original_vpk_names.clone()
        },
      )
    } else if !vpks.is_empty() {
      log::warn!("Manifest has no enabled VPKs for {mod_id}, using frontend VPK state");
      let vpk_filenames = Self::vpk_filenames(&vpks);
      (vpk_filenames.clone(), vpk_filenames)
    } else if let Some(local_mod) = self.mod_repository.get_mod(&mod_id)
      && !local_mod.installed_vpks.is_empty()
    {
      log::warn!("Manifest has no enabled VPKs for {mod_id}, using in-memory repository state");
      (
        local_mod.installed_vpks.clone(),
        if local_mod.original_vpk_names.is_empty() {
          local_mod.installed_vpks.clone()
        } else {
          local_mod.original_vpk_names.clone()
        },
      )
    } else if manifest_entry
      .as_ref()
      .is_some_and(|entry| !entry.enabled && !entry.disabled_vpks.is_empty())
    {
      log::info!("Mod {mod_id} is already disabled according to the profile manifest");
      return Ok(());
    } else {
      return Err(Error::ModInvalid(format!(
        "Cannot disable mod {mod_id}: no enabled VPK files are recorded for this profile"
      )));
    };

    // Enabled VPKs live in the mod's shard; the disabled prefixed copies always
    // go back to the profile base dir.
    let shard_index = manifest_entry
      .as_ref()
      .map(|entry| entry.shard)
      .unwrap_or(ShardIndex::FIRST);
    let enabled_dir = addons_path.shard_dir(shard_index);

    let prefixed_vpks = self.vpk_manager.disable_vpks_in(
      &enabled_dir,
      &addons_path,
      &mod_id,
      &installed_vpks,
      &original_vpk_names,
      MissingVpkPolicy::Reconcile,
    )?;

    manifest.mark_disabled(&mod_id, prefixed_vpks.clone(), original_vpk_names);
    if let Err(save_error) = manifest.save(&addons_path) {
      let rollback =
        self
          .vpk_manager
          .enable_vpks_in(&addons_path, &enabled_dir, &mod_id, &prefixed_vpks);
      return match rollback {
        Ok(_) => Err(save_error),
        Err(rollback_error) => Err(Error::RollbackFailed(format!(
          "Failed to save manifest: {save_error}. Failed to re-enable VPKs: {rollback_error}"
        ))),
      };
    }

    // The mod's shard may now be empty; drop stray empty shard folders.
    VpkManager::prune_empty_shard_dirs(&addons_path);

    if let Some(mut local_mod) = self.mod_repository.get_mod(&mod_id).cloned() {
      local_mod.installed_vpks = Vec::new();
      self.mod_repository.add_mod(local_mod);
    }

    log::info!(
      "Disabled mod {mod_id} with {} prefixed VPKs",
      prefixed_vpks.len()
    );

    self.invalidate_localization_overlay(profile_folder.as_deref());
    #[cfg(feature = "plugins")]
    crate::external_plugins::events::mod_disabled(&mod_id, profile_folder.as_deref());
    Ok(())
  }

  /// Inspect manifests without hydrating or repairing any profile before confirmation.
  pub(crate) fn skin_set_profiles(&self, mod_id: &str) -> Result<Vec<Option<String>>, Error> {
    let root = self.get_addons_path(None)?;
    let mut profiles = Vec::new();
    if !root.path().try_exists()? {
      return Ok(profiles);
    }
    let prefix = format!("{mod_id}_");
    let mut pending = vec![root.path().to_owned()];
    // Links wait until real folders are read, so an alias inside the addons
    // folder can't replace the path its profile is registered under.
    let mut linked = Vec::new();
    let mut visited = HashSet::new();
    while let Some(path) = pending.pop().or_else(|| linked.pop()) {
      if !visited.insert(path.canonicalize()?) {
        continue;
      }
      let mut has_prefixed_file = false;
      for entry in std::fs::read_dir(&path)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        if kind.is_dir() {
          pending.push(entry.path());
        } else if kind.is_symlink() && std::fs::metadata(entry.path())?.is_dir() {
          linked.push(entry.path());
        } else if entry
          .file_name()
          .to_str()
          .is_some_and(|name| name.starts_with(&prefix) && name.ends_with(".vpk"))
        {
          has_prefixed_file = true;
        }
      }
      let manifest = ProfileVpkManifest::load(&path)?;
      if !manifest.mods.contains_key(mod_id) {
        if !has_prefixed_file {
          continue;
        }
        // An interrupted install can leave a disabled VPK before the manifest is saved.
        let base = ProfileBase::new(&path)?;
        let claimed = Self::vpk_paths_claimed_by_others(mod_id, &manifest, &base);
        if self
          .unclaimed_prefixed_vpks(mod_id, &base, &claimed)?
          .is_empty()
        {
          continue;
        }
      }
      let folder = path
        .strip_prefix(root.path())
        .map_err(|e| Error::InvalidInput(e.to_string()))?;
      profiles.push(if folder.as_os_str().is_empty() {
        None
      } else {
        let folder = folder
          .to_str()
          .ok_or_else(|| Error::InvalidInput("Invalid skin set profile path.".into()))?;
        Some(folder.replace(std::path::MAIN_SEPARATOR, "/"))
      });
    }
    profiles.sort();
    Ok(profiles)
  }

  // Recheck under the manager lock in case an installation appeared after confirmation.
  pub(crate) fn delete_saved_skin_set(&self, store: &Path, mod_id: &str) -> Result<(), Error> {
    Self::ensure_safe_mod_id(mod_id)?;
    if !self.skin_set_profiles(mod_id)?.is_empty() {
      return Err(Error::InvalidInput(
        "This skin set is still installed in a profile. Try deleting it again.".into(),
      ));
    }
    let dir = store.join(mod_id);
    if dir.try_exists()? {
      self.filesystem.remove_directory_recursive(&dir)?;
    }
    Ok(())
  }

  /// Returns the choices the player made for the mod in this profile, for a
  /// reinstall to give back, or `None` when the profile had no entry for it.
  pub fn purge_mod(
    &mut self,
    mod_id: String,
    vpks: Vec<String>,
    profile_folder: Option<String>,
  ) -> Result<Option<KeptChoices>, Error> {
    let mods_path = self.get_mods_store_path()?;
    self.purge_mod_from(mod_id, vpks, profile_folder, &mods_path)
  }

  pub(crate) fn purge_mod_from(
    &mut self,
    mod_id: String,
    vpks: Vec<String>,
    profile_folder: Option<String>,
    mods_path: &Path,
  ) -> Result<Option<KeptChoices>, Error> {
    #[cfg(feature = "plugins")]
    let event_profile = profile_folder.clone();
    log::info!("Purging mod: {mod_id} (profile: {profile_folder:?})");
    // Not redundant with the check in `remove_mod_vpks`: when the addons
    // directory is missing that call is skipped, and this is all that stands
    // between a traversing ID and the recursive delete below.
    Self::ensure_safe_mod_id(&mod_id)?;

    // A mod whose download failed never reached the addons directory, which
    // may not exist at all yet - and without a game path there is no addons
    // directory to speak of. Nothing was installed in either case, but the
    // downloaded files still have to go, so neither may fail the purge.
    let mut kept_choices = None;
    match self.get_addons_path(profile_folder.as_deref()) {
      Ok(addons_path) if addons_path.path().exists() => {
        kept_choices = ProfileVpkManifest::load(&addons_path)?
          .mods
          .get(&mod_id)
          .map(KeptChoices::from);
        self.remove_mod_vpks(&mod_id, &vpks, profile_folder)?;
      }
      Ok(addons_path) => {
        log::info!("Addons path does not exist, skipping VPK cleanup: {addons_path:?}");
      }
      Err(Error::GamePathNotSet) => {
        log::info!("Game path not set, skipping VPK cleanup for mod: {mod_id}");
      }
      Err(e) => return Err(e),
    }

    self.mod_repository.remove_mod(&mod_id);

    // Only Delete set owns the shared configuration, even after the last profile detaches.
    if !mod_id.starts_with(SKIN_SET_PREFIX) {
      let user_mod_dir = mods_path.join(&mod_id);
      if user_mod_dir.exists() {
        log::info!("Removing user-mod folder: {user_mod_dir:?}");
        self.filesystem.remove_directory_recursive(&user_mod_dir)?;
      } else {
        log::warn!("User-mod folder not found, skipping: {user_mod_dir:?}");
      }
    }

    #[cfg(feature = "plugins")]
    crate::external_plugins::events::mod_removed(&mod_id, event_profile.as_deref());
    Ok(kept_choices)
  }

  /// Records a reinstalled mod that stays disabled the way disabling it did:
  /// its downloaded VPKs as disabled files, with the choices its purge returned.
  pub fn keep_disabled_mod_choices(
    &mut self,
    mod_id: &str,
    profile_folder: Option<String>,
    kept_choices: KeptChoices,
  ) -> Result<(), Error> {
    Self::ensure_safe_mod_id(mod_id)?;
    let addons_path = self.get_addons_path(profile_folder.as_deref())?;
    let prefixed_vpks = self.vpk_manager.find_prefixed_vpks(&addons_path, mod_id)?;
    // A download with several variants keeps its VPKs in the archive until
    // install picks one, so there is nothing to record the choices against.
    if prefixed_vpks.is_empty() {
      log::info!("No downloaded VPKs to keep the choices of disabled mod {mod_id} on");
      return Ok(());
    }
    let prefix = format!("{mod_id}_");
    let original_vpk_names = prefixed_vpks
      .iter()
      .map(|name| name.strip_prefix(&prefix).unwrap_or(name).to_string())
      .collect();

    let mut manifest = ProfileVpkManifest::open_for_write(&addons_path)?;
    manifest.mark_disabled(mod_id, prefixed_vpks, original_vpk_names);
    if let Some(entry) = manifest.mods.get_mut(mod_id) {
      kept_choices.restore_to(entry);
    }
    manifest.save(&addons_path)?;
    self.invalidate_localization_overlay(profile_folder.as_deref());
    Ok(())
  }

  /// Remove a mod's VPKs transactionally when the mod is purged.
  ///
  /// Files are first renamed to non-VPK staging names. The manifest is then
  /// committed without the mod, and only after that are the staged files
  /// deleted. A failed manifest write restores every staged file.
  pub fn remove_mod_vpks(
    &mut self,
    mod_id: &str,
    fallback_vpks: &[String],
    profile_folder: Option<String>,
  ) -> Result<usize, Error> {
    Self::ensure_safe_mod_id(mod_id)?;

    let addons_path = self.get_addons_path(profile_folder.as_deref())?;
    let mut manifest = ProfileVpkManifest::open_for_write(&addons_path)?;
    let manifest_entry = manifest.mods.get(mod_id).cloned();
    let claimed_by_others = Self::vpk_paths_claimed_by_others(mod_id, &manifest, &addons_path);
    // An enabled mod's entry omits the variants Mod Options parked; only this
    // scan finds them.
    let mut sources = self.unclaimed_prefixed_vpks(mod_id, &addons_path, &claimed_by_others)?;
    if let Some(entry) = &manifest_entry {
      sources.extend(
        entry
          .file_paths(&addons_path)
          .into_iter()
          .filter(|path| path.is_file()),
      );
    } else {
      sources.extend(self.unclaimed_fallback_vpks(
        mod_id,
        fallback_vpks,
        &addons_path,
        &claimed_by_others,
      ));
    }

    if sources.is_empty() && manifest_entry.is_none() {
      self.mod_repository.remove_mod(mod_id);
      return Ok(0);
    }

    let staging_name = format!("{}{mod_id}", shard::UPDATE_STAGING_PREFIX);
    let mut staging = VpkStaging::claim(&addons_path, &staging_name)?;
    let mut ordered_sources: Vec<PathBuf> = sources.into_iter().collect();
    ordered_sources.sort();
    let removed_count = ordered_sources.len();
    for source in &ordered_sources {
      if let Err(error) = staging.stage(&addons_path, source) {
        return Err(staging.rollback(error));
      }
    }

    manifest.remove_mod(mod_id);
    manifest.forget_files(&addons_path, &ordered_sources);
    if let Err(error) = manifest.save(&addons_path) {
      return Err(staging.rollback(error));
    }

    staging.commit();
    self.mod_repository.remove_mod(mod_id);
    VpkManager::prune_empty_shard_dirs(&addons_path);
    self.invalidate_localization_overlay(profile_folder.as_deref());

    Ok(removed_count)
  }

  /// Drop the manifest entries of mods whose every VPK the user deleted.
  ///
  /// Each mod is checked again here, under the manager lock, rather than
  /// trusting the caller's earlier snapshot: a mod that regained a file or
  /// became restorable in between keeps its entry. No file is touched.
  /// Returns the mods that were forgotten.
  pub fn forget_orphaned_mods(
    &mut self,
    mod_ids: &[String],
    profile_folder: Option<String>,
  ) -> Result<Vec<String>, Error> {
    let addons_path = self.get_addons_path(profile_folder.as_deref())?;
    let mods_store = self.get_mods_store_path().ok();
    let mut manifest = ProfileVpkManifest::open_for_write(&addons_path)?;
    let forgotten: Vec<String> = mod_ids
      .iter()
      .filter(|mod_id| {
        manifest.mods.get(*mod_id).is_some_and(|entry| {
          missing_mod_files(mod_id, entry, &addons_path, mods_store.as_deref())
            .is_some_and(|missing| missing.orphaned)
        })
      })
      .cloned()
      .collect();
    if forgotten.is_empty() {
      return Ok(forgotten);
    }

    for mod_id in &forgotten {
      manifest.remove_mod(mod_id);
    }
    manifest.save(&addons_path)?;
    for mod_id in &forgotten {
      self.mod_repository.remove_mod(mod_id);
    }
    self.invalidate_localization_overlay(profile_folder.as_deref());
    log::info!("Forgot mods whose VPKs were deleted (profile: {profile_folder:?}): {forgotten:?}");
    Ok(forgotten)
  }

  fn vpk_paths_claimed_by_others(
    mod_id: &str,
    manifest: &ProfileVpkManifest,
    addons_path: &ProfileBase,
  ) -> HashSet<PathBuf> {
    manifest
      .mods
      .iter()
      .filter(|(other_id, _)| other_id.as_str() != mod_id)
      .flat_map(|(_, entry)| entry.file_paths(addons_path))
      .collect()
  }

  fn unclaimed_prefixed_vpks(
    &self,
    mod_id: &str,
    addons_path: &ProfileBase,
    claimed: &HashSet<PathBuf>,
  ) -> Result<HashSet<PathBuf>, Error> {
    Ok(
      self
        .vpk_manager
        .find_prefixed_vpks(addons_path, mod_id)?
        .into_iter()
        .map(|prefixed_vpk| addons_path.join(prefixed_vpk))
        .filter(|path| !claimed.contains(path))
        .collect(),
    )
  }

  /// Bare fallback names resolve to shard 1, so the claimed filter is what
  /// stops a stale `pak01_dir.vpk` from deleting a different mod's file.
  fn unclaimed_fallback_vpks(
    &self,
    mod_id: &str,
    fallback_vpks: &[String],
    addons_path: &ProfileBase,
    claimed: &HashSet<PathBuf>,
  ) -> HashSet<PathBuf> {
    let mut fallback_names = fallback_vpks.to_vec();
    if let Some(repository_mod) = self.mod_repository.get_mod(mod_id) {
      fallback_names.extend(repository_mod.installed_vpks.clone());
    }
    fallback_names
      .iter()
      .map(|fallback| addons_path.locator_path(&ShardLocator::from_legacy_name(fallback)))
      .filter(|path| path.is_file() && !claimed.contains(path))
      .collect()
  }

  pub fn hydrate_mods_from_manifest(
    &mut self,
    profile_folder: Option<String>,
  ) -> Result<usize, Error> {
    self.migrate_profile_to_shards(profile_folder.clone())?;
    let addons_path = self.get_addons_path(profile_folder.as_deref())?;
    let manifest = ProfileVpkManifest::load(&addons_path)?;

    let mut hydrated = 0usize;
    for (mod_id, entry) in &manifest.mods {
      if self.mod_repository.get_mod(mod_id).is_some() {
        continue;
      }

      let installed_vpks = if entry.enabled {
        entry.current_vpks.clone()
      } else {
        Vec::new()
      };

      let deadlock_mod = Mod {
        id: mod_id.clone(),
        name: mod_id.clone(),
        is_map: false,
        installed_vpks,
        file_tree: None,
        install_order: entry.order,
        original_vpk_names: entry.original_vpk_names.clone(),
      };
      self.mod_repository.add_mod(deadlock_mod);
      hydrated += 1;
    }

    if hydrated > 0 {
      log::info!("Hydrated {hydrated} mods from manifest for profile {profile_folder:?}");
    }

    Ok(hydrated)
  }

  /// Replace VPK files for a mod
  pub fn replace_mod_vpks(
    &mut self,
    mod_id: String,
    source_vpk_paths: Vec<std::path::PathBuf>,
    installed_vpks_from_frontend: Vec<String>,
    profile_folder: Option<String>,
  ) -> Result<(), Error> {
    log::info!("Replacing VPK files for mod: {mod_id} (profile: {profile_folder:?})");
    log::info!("Installed VPKs from frontend: {installed_vpks_from_frontend:?}");
    paks::ensure_complete(&source_vpk_paths)?;

    let addons_path = self.get_addons_path(profile_folder.as_deref())?;

    // Use VPK info from frontend first, then try repository, then look for prefixed VPKs
    let manifest = ProfileVpkManifest::open_for_write(&addons_path)?;
    let target_shard = manifest
      .mods
      .get(&mod_id)
      .map(|entry| entry.shard)
      .unwrap_or(ShardIndex::FIRST);
    let enabled_dir = addons_path.shard_dir(target_shard);
    let installed_vpks = if let Some(entry) = manifest.mods.get(&mod_id)
      && !entry.current_vpks.is_empty()
    {
      log::info!("Using manifest VPKs for replacement");
      entry.current_vpks.clone()
    } else if !installed_vpks_from_frontend.is_empty() {
      log::info!("Using installed VPKs from frontend");
      installed_vpks_from_frontend
    } else if let Some(mod_info) = self.mod_repository.get_mod(&mod_id) {
      log::info!("Found mod in repository: {mod_id}");
      mod_info.installed_vpks.clone()
    } else {
      log::info!(
        "Mod not in repository and no installed VPKs provided, will find VPKs by prefix: {mod_id}"
      );
      // Mod not in repository - it might be disabled or the repository wasn't loaded
      // We'll let replace_vpks find the prefixed VPKs directly
      Vec::new()
    };

    if !installed_vpks.is_empty() {
      let existing_mod = self.mod_repository.get_mod(&mod_id).cloned();
      let mod_name = existing_mod
        .as_ref()
        .map(|mod_info| mod_info.name.as_str())
        .unwrap_or(&mod_id);
      self.update_mod_from_prepared(
        &mod_id,
        mod_name,
        &source_vpk_paths,
        existing_mod
          .as_ref()
          .and_then(|mod_info| mod_info.file_tree.clone()),
        profile_folder,
        true,
      )?;
      log::info!("Successfully replaced VPK files for mod: {mod_id}");
      return Ok(());
    }

    self.vpk_manager.replace_vpks(
      &addons_path,
      &enabled_dir,
      &mod_id,
      &source_vpk_paths,
      &installed_vpks,
    )?;

    let new_original_names: Vec<String> = source_vpk_paths
      .iter()
      .filter_map(|p| p.file_name().map(|f| f.to_string_lossy().to_string()))
      .collect();

    let mut manifest = ProfileVpkManifest::load(&addons_path)?;
    let prefixed_vpks = self.vpk_manager.find_prefixed_vpks(&addons_path, &mod_id)?;
    manifest.mark_disabled(&mod_id, prefixed_vpks, new_original_names);
    manifest.save(&addons_path)?;

    self.invalidate_localization_overlay(profile_folder.as_deref());
    log::info!("Successfully replaced VPK files for mod: {mod_id}");
    Ok(())
  }

  /// Replace a working install with already-extracted VPKs without deleting the
  /// old files first. Old paths are staged, new files are written, and the
  /// manifest is committed in one journaled operation.
  pub fn update_mod_from_prepared(
    &mut self,
    mod_id: &str,
    mod_name: &str,
    prepared_vpks: &[PathBuf],
    file_tree: Option<ModFileTree>,
    profile_folder: Option<String>,
    enabled: bool,
  ) -> Result<Mod, Error> {
    Self::ensure_safe_mod_id(mod_id)?;
    if prepared_vpks.is_empty() {
      return Err(Error::InvalidInput(
        "No prepared VPKs provided for update".to_string(),
      ));
    }
    // An update keeps the install's rule: name order, then the file tree's
    // load order when there is a tree.
    let mut prepared_vpks = prepared_vpks.to_vec();
    prepared_vpks.sort_by(|a, b| a.file_name().cmp(&b.file_name()));
    if let Some(tree) = &file_tree {
      tree.sort_in_load_order(&mut prepared_vpks, |path| {
        path
          .file_name()
          .and_then(|name| name.to_str())
          .unwrap_or_default()
      });
    }

    let addons_path = self.get_addons_path(profile_folder.as_deref())?;
    let mut manifest = ProfileVpkManifest::open_for_write(&addons_path)?;
    let existing = manifest.mods.get(mod_id).cloned();
    let install_order = existing.as_ref().and_then(|entry| entry.order);
    let old_count = existing
      .as_ref()
      .filter(|entry| entry.enabled)
      .map(|entry| entry.current_vpks.len() as u32)
      .unwrap_or(0);
    let target_shard = if enabled {
      Self::choose_shard_for(
        &addons_path,
        existing.as_ref().map(|entry| (entry.shard, old_count)),
        prepared_vpks.len() as u32,
      )?
    } else {
      shard::ShardIndex::FIRST
    };
    let destination_dir = if enabled {
      addons_path.shard_dir(target_shard)
    } else {
      addons_path.to_path_buf()
    };
    std::fs::create_dir_all(&destination_dir)?;

    let reuse_names = existing.as_ref().is_some_and(|entry| {
      entry.enabled
        && entry.shard == target_shard
        && entry.current_vpks.len() == prepared_vpks.len()
    });
    let staging_name = format!("{}{mod_id}", shard::UPDATE_STAGING_PREFIX);
    let mut staging = VpkStaging::claim(&addons_path, &staging_name)?;

    if let Some(entry) = &existing {
      for path in entry.file_paths(&addons_path) {
        if path.is_file()
          && let Err(error) = staging.stage(&addons_path, &path)
        {
          return Err(staging.rollback(error));
        }
      }
    }
    // Files Mod Options parked hold the old version's bytes, so enabling one
    // later has to fetch it from the update instead.
    let parked = match self.vpk_manager.find_prefixed_vpks(&addons_path, mod_id) {
      Ok(names) => names,
      Err(error) => return Err(staging.rollback(error)),
    };
    for name in parked {
      if let Err(error) = staging.stage(&addons_path, &addons_path.join(name)) {
        return Err(staging.rollback(error));
      }
    }

    let dest_names = if !enabled {
      prepared_vpks
        .iter()
        .map(|path| {
          format!(
            "{mod_id}_{}",
            path.file_name().unwrap_or_default().to_string_lossy()
          )
        })
        .collect()
    } else if reuse_names {
      existing
        .as_ref()
        .map(|entry| entry.current_vpks.clone())
        .unwrap_or_default()
    } else {
      match crate::mod_manager::vpk_manager::allocate_enabled_vpk_names(
        &destination_dir,
        prepared_vpks.len(),
      ) {
        Ok(names) => names,
        Err(error) => return Err(staging.rollback(error)),
      }
    };

    for (source, dest_name) in prepared_vpks.iter().zip(dest_names.iter()) {
      let dest = destination_dir.join(dest_name);
      if let Err(error) = staging.track_created(&dest) {
        return Err(staging.rollback(error));
      }
      if let Err(error) = crate::mod_manager::atomic_file::copy(source, &dest) {
        return Err(staging.rollback(error));
      }
    }

    let original_vpk_names: Vec<String> = prepared_vpks
      .iter()
      .filter_map(|path| {
        path
          .file_name()
          .map(|name| name.to_string_lossy().into_owned())
      })
      .collect();

    if enabled {
      manifest.mark_enabled(
        mod_id,
        dest_names.clone(),
        original_vpk_names.clone(),
        install_order,
        target_shard,
      );
    } else {
      manifest.mark_disabled(mod_id, dest_names.clone(), original_vpk_names.clone());
    }

    let pending = PendingVpkOperation::with_staging((), staging);
    pending.commit_manifest(&manifest, &addons_path)?;

    let previous_mod = self.mod_repository.get_mod(mod_id);
    let updated = Mod {
      id: mod_id.to_string(),
      name: mod_name.to_string(),
      is_map: previous_mod.is_some_and(|mod_info| mod_info.is_map),
      installed_vpks: if enabled { dest_names } else { Vec::new() },
      file_tree: file_tree.or_else(|| previous_mod.and_then(|mod_info| mod_info.file_tree.clone())),
      install_order,
      original_vpk_names,
    };
    self.mod_repository.add_mod(updated.clone());
    #[cfg(feature = "plugins")]
    crate::external_plugins::events::mod_updated(mod_id, profile_folder.as_deref());
    self.invalidate_localization_overlay(profile_folder.as_deref());
    Ok(updated)
  }
}
