use super::receipt::REPAIR_REVISION;
use super::*;
use crate::mod_manager::localization_overlay::{self, GameIndex, StandaloneMod};
use crate::mod_manager::mod_health::{
  self, CachedModHealth, CompatibilityChoice, FixModsResult, FixModsStatus, HealthKey, ModFindings,
  ModHealthCheck, ModHealthProgress, ModHealthReport, ModHealthSource, ProfileHealth,
};
use crate::mod_manager::vdata_history::VdataHistoryIndex;
use std::collections::BTreeSet;
use std::ops::DerefMut;

static CHECK_LOCK: Mutex<()> = Mutex::new(());

/// Paths needed to check a profile's mods without holding the mod manager.
pub struct ModHealthContext {
  citadel: PathBuf,
  base: ProfileBase,
  app_data: PathBuf,
  overlay_path: PathBuf,
  /// The install's observed game data, which every repair receipt digests.
  history: Option<PathBuf>,
}

struct InstalledMod {
  id: String,
  vpks: Vec<PathBuf>,
  key: HealthKey,
  choice: CompatibilityChoice,
  enabled: bool,
}

impl InstalledMod {
  fn input(&self) -> LocalizationModInput {
    LocalizationModInput {
      mod_id: self.id.clone(),
      vpks: self.vpks.clone(),
    }
  }
}

impl ModManager {
  pub fn mod_health_context(
    &self,
    profile_folder: Option<&str>,
  ) -> Result<ModHealthContext, Error> {
    self.mod_health_context_in(profile_folder, self.get_app_local_data_path()?)
  }

  pub(super) fn mod_health_context_in(
    &self,
    profile_folder: Option<&str>,
    app_data: PathBuf,
  ) -> Result<ModHealthContext, Error> {
    let citadel = self.citadel_path()?;
    Ok(ModHealthContext {
      history: history::path(&citadel),
      citadel,
      base: self.get_addons_path(profile_folder)?,
      app_data,
      overlay_path: self.localization_overlay_vpk_path(profile_folder)?,
    })
  }

  /// Turns compatibility on for exactly the listed mods, clearing any earlier
  /// choice of original files, and captures what the repair package needs.
  /// Fixing is an explicit choice, so it also accepts the mods' own asset and
  /// data findings for their current files. The choices stay saved when
  /// something else still needs review. Returns `None` when the package is
  /// already current; otherwise build the plan without the lock and pass it
  /// to [`Self::finish_fix_mods`].
  pub fn begin_fix_mods(
    &mut self,
    profile_folder: Option<&str>,
    mod_ids: &[String],
  ) -> Result<Option<ModFixRefresh>, Error> {
    if self.is_game_running()? {
      return Err(Error::GameRunning);
    }
    if self.write_mod_compatibility(mod_ids, true, profile_folder)? {
      self.notify_compatibility_changed(profile_folder);
    }
    let Some(mut refresh) = self.begin_mod_fix_refresh(profile_folder)? else {
      self.apply_profile_gameinfo(profile_folder.map(str::to_owned))?;
      return Ok(None);
    };
    refresh.plan = self.take_cached_plan(&refresh.key)?;
    Ok(Some(refresh))
  }

  /// Writes the repair package from a plan built by [`ModFixRefresh::build`].
  /// Mods that changed during the build send the player to the review, which
  /// analyses them again.
  pub fn finish_fix_mods(
    &mut self,
    refresh: ModFixRefresh,
    plan: LocalizationOverlayPlan,
  ) -> Result<FixModsResult, Error> {
    if self.is_game_running()? {
      return Err(Error::GameRunning);
    }
    let profile_folder = refresh.profile_folder.clone();
    let search_paths_revision = refresh.search_paths_revision;
    self.report_plan_stage(RepairPlanStage::WritingPackage);
    let status = match self.commit_mod_fix_refresh(refresh, plan) {
      Ok(true) => FixModsStatus::Applied,
      Ok(false) | Err(Error::ModDataReviewRequired) => FixModsStatus::ReviewRequired,
      Err(error) => return Err(error),
    };
    let current_revision = self.config_manager.search_paths_revision();
    // begin_fix_mods saves the fix choice before capturing this revision, so
    // even a later mount of the same profile already includes its repair path.
    if current_revision == search_paths_revision {
      self.apply_profile_gameinfo(profile_folder)?;
    } else {
      log::info!(
        "Keeping newer search paths after fixing profile {profile_folder:?}: revision {search_paths_revision} changed to {current_revision}"
      );
    }
    Ok(FixModsResult { status })
  }

  /// Fixes the listed mods in one step. `manager` is called before and after
  /// the plan build, so the slow build can run without the mod manager lock.
  pub fn fix_mods<M: DerefMut<Target = ModManager>>(
    manager: impl Fn() -> Result<M, Error>,
    profile_folder: Option<&str>,
    mod_ids: &[String],
    progress: &dyn Fn(RepairPlanProgress),
  ) -> Result<FixModsResult, Error> {
    let Some(refresh) = manager()?.begin_fix_mods(profile_folder, mod_ids)? else {
      return Ok(FixModsResult {
        status: FixModsStatus::Applied,
      });
    };
    let (refresh, plan) = refresh.build(progress)?;
    manager()?.finish_fix_mods(refresh, plan)
  }

  pub(super) fn record_launch_health(
    &self,
    profile_folder: Option<&str>,
    analysis: &LocalizationOverlayAnalysis,
  ) -> Result<(), Error> {
    self
      .mod_health_context(profile_folder)?
      .record_launch(analysis)
  }
}

impl ModHealthContext {
  /// Saves the combined analysis's findings for the opted-in mods.
  pub(super) fn record_launch(&self, analysis: &LocalizationOverlayAnalysis) -> Result<(), Error> {
    let entries = self
      .installed()?
      .into_iter()
      .filter(|installed| analysis.compatibility_mod_ids.contains(&installed.id))
      .map(|installed| {
        let covered = localization_overlay::has_checkable_resources(&installed.input())?;
        let findings = ModFindings::from_analysis(analysis, &installed.id, covered);
        Ok((
          installed.id,
          CachedModHealth::new(installed.key, findings, ModHealthSource::Launch),
        ))
      })
      .collect::<Result<Vec<_>, Error>>()?;
    mod_health::record(
      &self.app_data,
      &self.profile_key(),
      history::version(&self.citadel),
      entries,
    )
  }

  fn profile_key(&self) -> String {
    self.base.to_string_lossy().into_owned()
  }

  /// Every manifest mod whose files exist, enabled or not.
  fn installed(&self) -> Result<Vec<InstalledMod>, Error> {
    let game_build = history::version(&self.citadel);
    let mut installed = Vec::new();
    for (id, entry) in ProfileVpkManifest::load(&self.base)?.mods {
      let vpks = entry.file_paths(&self.base);
      if vpks.is_empty() {
        continue;
      }
      match HealthKey::stamp(&vpks, game_build, REPAIR_REVISION) {
        Ok(key) => installed.push(InstalledMod {
          id,
          vpks,
          key,
          choice: if entry.compatibility_enabled {
            CompatibilityChoice::Enabled
          } else if entry.compatibility_opted_out {
            CompatibilityChoice::OriginalFiles
          } else {
            CompatibilityChoice::Unset
          },
          enabled: entry.enabled,
        }),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => {
          log::warn!("Skipping unreadable mod {id} in health inventory: {error}");
        }
      }
    }
    Ok(installed)
  }

  fn report_for(&self, health: &ProfileHealth, installed: &[InstalledMod]) -> ModHealthReport {
    let applied = self.applied_mods().unwrap_or_else(|error| {
      log::warn!("Could not verify applied compatibility repairs: {error}");
      BTreeSet::new()
    });
    health.report(
      history::version(&self.citadel),
      installed.iter().map(|installed| {
        // The game only loads enabled mods, so only their repairs must be in
        // the package. A disabled mod keeps its saved choice; enabling it
        // rebuilds the package with its repairs.
        let choice = match installed.choice {
          CompatibilityChoice::Enabled if installed.enabled && !applied.contains(&installed.id) => {
            CompatibilityChoice::Unset
          }
          choice => choice,
        };
        (installed.id.as_str(), &installed.key, choice)
      }),
    )
  }

  fn applied_mods(&self) -> Result<BTreeSet<String>, Error> {
    let Some(receipt) = receipt::load(&self.overlay_path)? else {
      return Ok(BTreeSet::new());
    };
    let (_, _, key) = ModManager::localization_overlay_inputs_at(
      self.citadel.clone(),
      self.base.clone(),
      self.overlay_path.clone(),
    )?;
    if receipt.is_current_fast(&key)? {
      Ok(key.compatibility_mod_ids)
    } else {
      Ok(BTreeSet::new())
    }
  }

  pub fn report(&self) -> Result<ModHealthReport, Error> {
    let installed = self.installed()?;
    Ok(self.report_for(
      &mod_health::load(&self.app_data, &self.profile_key()),
      &installed,
    ))
  }

  /// Analyses each selected mod on its own against the installed game. Without
  /// `force`, mods with a current cache entry are skipped. A mod that cannot be
  /// analysed is logged and left unchecked rather than labelled.
  pub fn check(
    &self,
    mod_ids: Option<&[String]>,
    force: bool,
    progress: impl Fn(ModHealthProgress),
  ) -> Result<ModHealthCheck, Error> {
    let _running = CHECK_LOCK.lock().unwrap_or_else(|error| error.into_inner());
    let profile = self.profile_key();
    let installed = self.installed()?;
    let cached = mod_health::load(&self.app_data, &profile);
    let pending: Vec<_> = installed
      .iter()
      .filter(|installed| mod_ids.is_none_or(|ids| ids.contains(&installed.id)))
      .filter(|installed| force || !cached.is_current(&installed.id, &installed.key))
      .collect();
    let total = pending.len() as u32;
    progress(ModHealthProgress { checked: 0, total });
    if pending.is_empty() {
      return Ok(ModHealthCheck {
        report: self.report_for(&cached, &installed),
        history_changed: false,
      });
    }
    let game_build = history::version(&self.citadel);
    let mut observed = history::load(self.history.as_deref());
    let mut recorded = BTreeSet::new();
    // Pre-screen for checkable resources before opening the full GameIndex so
    // batches of sound-only or non-checkable mods skip parsing game VPKs.
    let screened: Vec<Result<Option<LocalizationModInput>, Error>> = pending
      .iter()
      .map(|installed| {
        let input = installed.input();
        if localization_overlay::has_checkable_resources(&input)? {
          Ok(Some(input))
        } else {
          Ok(None)
        }
      })
      .collect();
    let needs_game_index = screened.iter().any(|item| matches!(item, Ok(Some(_))));
    let game = if needs_game_index {
      Some(GameIndex::open_cached(&self.citadel)?)
    } else {
      None
    };
    // Analyses borrow the history, so every mod's game tables are learned
    // first, in the same order as before; the analyses then run side by side.
    let observing: Vec<_> = screened
      .into_iter()
      .map(|item| match item {
        Ok(Some(input)) => {
          let game = game.as_ref().expect("game index opened for checkable mods");
          let (standalone, changed) =
            StandaloneMod::observe(game, input, &mut observed, game_build, &mut recorded)?;
          Ok(ObservedMod::Standalone(Box::new(standalone), changed))
        }
        Ok(None) => Ok(ObservedMod::Uncovered),
        Err(error) => Err(error),
      })
      .collect();
    let results = analyse_mods(observing, &observed, |checked| {
      progress(ModHealthProgress { checked, total })
    });
    let mut learned = false;
    let mut entries = Vec::with_capacity(pending.len());
    for (installed, result) in pending.into_iter().zip(results) {
      match result {
        Ok((findings, changed)) => {
          learned |= changed;
          entries.push((installed, findings));
        }
        Err(error) => log::warn!(
          "Skipped compatibility check for mod {}: {error}",
          installed.id
        ),
      }
    }
    // Enabling, disabling or reordering a mod renames its files, and a read of
    // the old name mid-analysis fails as if the mod were broken. The key
    // ignores names, so such a result would stick: save only results whose
    // files are still where they were read, and drop what was cached for the
    // rest. The change that moved them schedules another check.
    let (entries, moved): (Vec<_>, Vec<_>) = entries.into_iter().partition(|(installed, _)| {
      HealthKey::stamp(&installed.vpks, game_build, REPAIR_REVISION)
        .is_ok_and(|key| key == installed.key)
    });
    // Persist the batch once instead of reading and rewriting the whole cache
    // for each mod. Progress events still describe every completed analysis.
    // A forced standalone check may replace a stale Launch entry only when the
    // mod is no longer opted into combined repairs and no newer Launch entry
    // was recorded while this check ran.
    if !entries.is_empty() {
      let current_choices: std::collections::HashMap<String, CompatibilityChoice> = self
        .installed()
        .map(|current| current.into_iter().map(|m| (m.id, m.choice)).collect())
        .unwrap_or_default();
      mod_health::record_with_options(
        &self.app_data,
        &profile,
        game_build,
        entries.into_iter().map(|(installed, findings)| {
          let current_choice = current_choices
            .get(&installed.id)
            .copied()
            .unwrap_or(installed.choice);
          let overwrite_launch = force && current_choice != CompatibilityChoice::Enabled;
          (
            installed.id.clone(),
            CachedModHealth::new(installed.key.clone(), findings, ModHealthSource::Standalone),
            overwrite_launch,
          )
        }),
        Some(&cached),
      )?;
    }
    if !moved.is_empty() {
      let moved: Vec<_> = moved
        .into_iter()
        .map(|(installed, _)| installed.id.clone())
        .collect();
      log::info!("Mods changed while their compatibility was checked, checking again: {moved:?}");
      mod_health::forget(&self.app_data, &profile, &cached, &moved)?;
    }
    let mut history_changed = false;
    if learned && let Some(path) = &self.history {
      match history::save_merged(path, &observed) {
        Ok(_) => history_changed = true,
        Err(error) => log::warn!("Could not persist observed compatibility history: {error}"),
      }
    }
    Ok(ModHealthCheck {
      report: self.report()?,
      history_changed,
    })
  }
}

/// The most mods analysed at once. With shared GameIndex and ParseCache, up to
/// 4 workers parallelize large library checks without excessive memory growth.
const MAX_WORKERS: usize = 4;

enum ObservedMod {
  Uncovered,
  Standalone(Box<StandaloneMod>, bool),
}

/// Analyses the observed mods on up to [`MAX_WORKERS`] threads and returns
/// their results in the order given. `checked` counts finished mods.
fn analyse_mods(
  observing: Vec<Result<ObservedMod, Error>>,
  observed: &VdataHistoryIndex,
  checked: impl Fn(u32),
) -> Vec<Result<(ModFindings, bool), Error>> {
  let workers = std::thread::available_parallelism()
    .map_or(1, std::num::NonZero::get)
    .min(MAX_WORKERS);
  analyse_on(workers, observing, observed, checked)
}

/// Release builds abort on panic, so a worker the OS refuses is skipped, and
/// the calling thread does the work when none starts.
fn analyse_on(
  workers: usize,
  observing: Vec<Result<ObservedMod, Error>>,
  observed: &VdataHistoryIndex,
  checked: impl Fn(u32),
) -> Vec<Result<(ModFindings, bool), Error>> {
  let count = observing.len();
  let queue = Mutex::new(observing.into_iter().enumerate());
  let (sender, receiver) = std::sync::mpsc::channel();
  let mut results: Vec<_> = std::iter::repeat_with(|| None).take(count).collect();
  let mut done = 0;
  let mut finish = |index: usize, result| {
    results[index] = Some(result);
    done += 1;
    checked(done);
  };
  std::thread::scope(|scope| {
    let mut started = 0;
    for _ in 0..workers.min(count) {
      let sender = sender.clone();
      let queue = &queue;
      let worker = std::thread::Builder::new().spawn_scoped(scope, move || {
        analyse_queue(queue, observed, |index, result| {
          sender.send((index, result)).is_ok()
        });
      });
      match worker {
        Ok(_) => started += 1,
        Err(error) => {
          log::warn!("Could not start a compatibility check worker: {error}");
          break;
        }
      }
    }
    drop(sender);
    if started == 0 {
      analyse_queue(&queue, observed, |index, result| {
        finish(index, result);
        true
      });
    }
    for (index, result) in receiver {
      finish(index, result);
    }
  });
  results
    .into_iter()
    .map(|result| result.expect("every queued mod has a result"))
    .collect()
}

/// Analyses queued mods until the queue is empty or `finished` returns false.
fn analyse_queue(
  queue: &Mutex<impl Iterator<Item = (usize, Result<ObservedMod, Error>)>>,
  observed: &VdataHistoryIndex,
  mut finished: impl FnMut(usize, Result<(ModFindings, bool), Error>) -> bool,
) {
  loop {
    let next = queue
      .lock()
      .unwrap_or_else(|error| error.into_inner())
      .next();
    let Some((index, observing)) = next else {
      break;
    };
    let result = observing.and_then(|observing| match observing {
      ObservedMod::Uncovered => Ok((ModFindings::uncovered(), false)),
      ObservedMod::Standalone(standalone, changed) => {
        let plan = standalone.analyse(observed)?;
        let findings = ModFindings::from_analysis(&plan.analysis, standalone.mod_id(), true);
        Ok((findings, changed))
      }
    });
    if !finished(index, result) {
      break;
    }
  }
}

#[cfg(test)]
mod tests {
  use super::super::tests::write_vpk;
  use super::*;
  use crate::mod_manager::localization_overlay::tests::compiled_resource;
  use crate::mod_manager::mod_health::ModHealthStatus;
  use crate::mod_manager::vpk_manifest::ProfileVpkManifestEntry;
  use vpkmanager::source2::kv3::Value as Kv3Value;

  fn status(report: &ModHealthReport, mod_id: &str) -> Option<ModHealthStatus> {
    report
      .mods
      .iter()
      .find(|health| health.mod_id == mod_id)
      .map(|health| health.status)
  }

  #[test]
  fn checks_enabled_and_disabled_mods_once_until_their_files_change() {
    let temp = tempfile::tempdir().unwrap();
    let citadel = temp.path().join("game/citadel");
    fs::create_dir_all(&citadel).unwrap();
    fs::write(citadel.join("steam.inf"), b"ClientVersion=100\n").unwrap();
    let base = ProfileBase::new(citadel.join("addons")).unwrap();
    write_vpk(
      &base.join("pak01_dir.vpk"),
      &[("sounds/a.vsnd_c", b"sound")],
    );
    write_vpk(
      &base.join("text_pak02_dir.vpk"),
      &[(
        "resource/localization/custom/custom_english.txt",
        b"\"lang\"\n{\n\"Language\" \"English\"\n\"Tokens\"\n{\n\"custom_token\" \"Hello\"\n}\n}\n",
      )],
    );
    let mut manifest = ProfileVpkManifest::default();
    manifest.mark_enabled(
      "sounds",
      vec!["pak01_dir.vpk".into()],
      vec![],
      None,
      ShardIndex::FIRST,
    );
    manifest.mods.insert(
      "text".into(),
      ProfileVpkManifestEntry {
        disabled_vpks: vec!["text_pak02_dir.vpk".into()],
        ..Default::default()
      },
    );
    manifest.mods.insert(
      "deleted".into(),
      ProfileVpkManifestEntry {
        disabled_vpks: vec!["deleted_pak03_dir.vpk".into()],
        ..Default::default()
      },
    );
    manifest.save(&base).unwrap();
    let context = ModHealthContext {
      citadel,
      base: base.clone(),
      app_data: temp.path().join("app-data"),
      overlay_path: temp
        .path()
        .join("game/citadel/dmm_localization_default")
        .join(OVERLAY_VPK_NAME),
      history: Some(temp.path().join("cache/vdata-history.bin")),
    };
    assert!(context.report().unwrap().mods.is_empty());

    let progress = Mutex::new(Vec::new());
    let record = |update: ModHealthProgress| progress.lock().unwrap().push(update);
    let report = context.check(None, false, record).unwrap().report;
    assert_eq!(report.game_build, Some(100));
    assert_eq!(status(&report, "sounds"), Some(ModHealthStatus::NotCovered));
    assert_eq!(status(&report, "text"), Some(ModHealthStatus::Works));
    assert_eq!(status(&report, "deleted"), None);
    assert_eq!(
      progress.lock().unwrap().last(),
      Some(&ModHealthProgress {
        checked: 2,
        total: 2
      })
    );
    assert_eq!(context.report().unwrap(), report);

    progress.lock().unwrap().clear();
    context.check(None, false, record).unwrap();
    assert_eq!(
      *progress.lock().unwrap(),
      [ModHealthProgress {
        checked: 0,
        total: 0
      }]
    );

    write_vpk(
      &base.join("pak01_dir.vpk"),
      &[("sounds/b.vsnd_c", b"changed sound")],
    );
    assert_eq!(status(&context.report().unwrap(), "sounds"), None);
    progress.lock().unwrap().clear();
    context
      .check(Some(&["sounds".into(), "text".into()]), false, record)
      .unwrap();
    assert_eq!(progress.lock().unwrap()[0].total, 1);

    progress.lock().unwrap().clear();
    context.check(Some(&["text".into()]), true, record).unwrap();
    assert_eq!(progress.lock().unwrap()[0].total, 1);

    fs::write(context.citadel.join("steam.inf"), b"ClientVersion=101\n").unwrap();
    let report = context.report().unwrap();
    assert!(report.mods.is_empty());
    assert_eq!(report.previous_game_build, Some(100));
    let report = context.check(None, false, |_| {}).unwrap().report;
    assert_eq!(report.mods.len(), 2);
    assert_eq!(report.game_build, Some(101));
    assert_eq!(report.previous_game_build, Some(100));
  }

  #[test]
  fn rechecks_a_mod_turned_on_while_it_was_checked() {
    let temp = tempfile::tempdir().unwrap();
    let citadel = temp.path().join("game/citadel");
    let text = "resource/localization/e2e/e2e_english.txt";
    let game_text = citadel.join(text);
    fs::create_dir_all(game_text.parent().unwrap()).unwrap();
    fs::write(
      &game_text,
      b"\"lang\"\n{\n\"Language\" \"English\"\n\"Tokens\"\n{\n\"e2e_kept\" \"Kept\"\n\"e2e_new\" \"New\"\n}\n}\n",
    )
    .unwrap();
    let base = ProfileBase::new(citadel.join("addons")).unwrap();
    // Downloaded but not turned on yet; its copy of the game text lacks a token.
    write_vpk(
      &base.join("text_download.vpk"),
      &[(
        text,
        b"\"lang\"\n{\n\"Language\" \"English\"\n\"Tokens\"\n{\n\"e2e_kept\" \"Kept\"\n}\n}\n",
      )],
    );
    let mut manifest = ProfileVpkManifest::default();
    manifest.mods.insert(
      "text".into(),
      ProfileVpkManifestEntry {
        disabled_vpks: vec!["text_download.vpk".into()],
        ..Default::default()
      },
    );
    manifest.save(&base).unwrap();
    let context = ModHealthContext {
      citadel,
      base: base.clone(),
      app_data: temp.path().join("app-data"),
      overlay_path: temp
        .path()
        .join("game/citadel/dmm_localization_default")
        .join(OVERLAY_VPK_NAME),
      history: Some(temp.path().join("cache/vdata-history.bin")),
    };
    // A wrong verdict an earlier check saved for these files.
    let key = HealthKey::stamp(&[base.join("text_download.vpk")], None, REPAIR_REVISION).unwrap();
    mod_health::record(
      &context.app_data,
      &context.profile_key(),
      None,
      [(
        "text".to_string(),
        CachedModHealth::new(key, ModFindings::uncovered(), ModHealthSource::Standalone),
      )],
    )
    .unwrap();

    // Progress fires after the mod's analysis and before the batch is saved.
    let report = context
      .check(None, true, |update| {
        if update.checked == 1 {
          fs::rename(base.join("text_download.vpk"), base.join("pak01_dir.vpk")).unwrap();
          let mut manifest = ProfileVpkManifest::load(&base).unwrap();
          manifest.mark_enabled(
            "text",
            vec!["pak01_dir.vpk".into()],
            vec![],
            None,
            ShardIndex::FIRST,
          );
          manifest.save(&base).unwrap();
        }
      })
      .unwrap()
      .report;
    assert_eq!(status(&report, "text"), None);

    let progress = Mutex::new(Vec::new());
    let report = context
      .check(None, false, |update| progress.lock().unwrap().push(update))
      .unwrap()
      .report;
    assert_eq!(progress.lock().unwrap()[0].total, 1);
    assert_eq!(status(&report, "text"), Some(ModHealthStatus::Fixable));
  }

  #[test]
  fn reports_a_history_change_only_when_it_saves_newly_observed_game_data() {
    let temp = tempfile::tempdir().unwrap();
    let citadel = temp.path().join("game/citadel");
    fs::create_dir_all(&citadel).unwrap();
    fs::write(citadel.join("steam.inf"), b"ClientVersion=100\n").unwrap();
    let table = compiled_resource(
      (0..4)
        .map(|row| {
          (
            format!("e2e_row_{row}"),
            Kv3Value::Object(vec![("value".into(), Kv3Value::Int(row))]),
          )
        })
        .collect(),
    );
    let table_path = "scripts/e2e_status.vdata_c";
    write_vpk(&citadel.join("pak01_dir.vpk"), &[(table_path, &table)]);
    let base = ProfileBase::new(citadel.join("addons")).unwrap();
    write_vpk(&base.join("pak01_dir.vpk"), &[(table_path, &table)]);
    let mut manifest = ProfileVpkManifest::default();
    manifest.mark_enabled(
      "data",
      vec!["pak01_dir.vpk".into()],
      vec![],
      None,
      ShardIndex::FIRST,
    );
    manifest.save(&base).unwrap();
    let history = temp.path().join("cache/vdata-history.bin");
    let context = ModHealthContext {
      citadel,
      base,
      app_data: temp.path().join("app-data"),
      overlay_path: temp
        .path()
        .join("game/citadel/dmm_localization_default")
        .join(OVERLAY_VPK_NAME),
      history: Some(history.clone()),
    };
    let check = || context.check(None, true, |_| {}).unwrap().history_changed;

    assert!(check(), "learning the game's table saves history");
    assert!(history.is_file());
    assert!(!check(), "the same table is already known");

    // History can't be saved over a directory, so the check must not report a
    // change it didn't persist.
    fs::remove_file(&history).unwrap();
    fs::create_dir(&history).unwrap();
    assert!(!check(), "a failed save is not a history change");
  }

  #[test]
  fn a_failed_mod_does_not_discard_successful_batch_results() {
    let temp = tempfile::tempdir().unwrap();
    let citadel = temp.path().join("citadel");
    fs::create_dir_all(&citadel).unwrap();
    let base = ProfileBase::new(citadel.join("addons")).unwrap();
    write_vpk(&base.join("good_dir.vpk"), &[("sounds/a.vsnd_c", b"sound")]);
    fs::write(base.join("bad_dir.vpk"), b"broken archive").unwrap();
    let mut manifest = ProfileVpkManifest::default();
    for id in ["good", "bad"] {
      manifest.mods.insert(
        id.into(),
        ProfileVpkManifestEntry {
          disabled_vpks: vec![format!("{id}_dir.vpk")],
          ..Default::default()
        },
      );
    }
    manifest.save(&base).unwrap();
    let context = ModHealthContext {
      citadel,
      base,
      app_data: temp.path().join("app-data"),
      overlay_path: temp
        .path()
        .join("dmm_localization_default")
        .join(OVERLAY_VPK_NAME),
      history: Some(temp.path().join("cache/vdata-history.bin")),
    };
    let progress = Mutex::new(Vec::new());
    let report = context
      .check(None, false, |event| progress.lock().unwrap().push(event))
      .unwrap()
      .report;
    assert_eq!(status(&report, "good"), Some(ModHealthStatus::NotCovered));
    assert_eq!(status(&report, "bad"), None);
    assert_eq!(context.report().unwrap(), report);
    assert_eq!(
      progress.lock().unwrap().last(),
      Some(&ModHealthProgress {
        checked: 2,
        total: 2
      })
    );
  }

  #[test]
  fn a_batch_keeps_each_mods_failure_and_learning_as_when_checked_in_order() {
    let temp = tempfile::tempdir().unwrap();
    let citadel = temp.path().join("game/citadel");
    fs::create_dir_all(&citadel).unwrap();
    fs::write(citadel.join("steam.inf"), b"ClientVersion=100\n").unwrap();
    // The broken game table sorts first, so a mod that ships it stops learning there.
    let broken = "scripts/e2e_0_broken.vdata_c";
    let [first, second, third] = [
      "scripts/e2e_1.vdata_c",
      "scripts/e2e_2.vdata_c",
      "scripts/e2e_3.vdata_c",
    ];
    let rows = |name: &str| {
      vec![(
        format!("{name}_row"),
        Kv3Value::Object(vec![("value".into(), Kv3Value::Int(1))]),
      )]
    };
    let table = |name: &str| compiled_resource(rows(name));
    write_vpk(
      &citadel.join("pak01_dir.vpk"),
      &[
        (broken, b"not a compiled resource"),
        (first, &table("first")),
        (second, &table("second")),
        (third, &table("third")),
      ],
    );
    let base = ProfileBase::new(citadel.join("addons")).unwrap();
    // Checked in id order: `a` fails while learning, `b` learns `second` and
    // then fails in its analysis, `c` works and `d` has nothing to check.
    let mods = [
      (
        "a",
        vec![(broken, table("broken")), (first, table("first"))],
      ),
      (
        "b",
        vec![(broken, table("broken")), (second, table("second"))],
      ),
      ("c", vec![(third, table("third"))]),
      ("d", vec![("sounds/a.vsnd_c", b"sound".to_vec())]),
    ];
    let mut manifest = ProfileVpkManifest::default();
    for (id, files) in &mods {
      let files: Vec<_> = files
        .iter()
        .map(|(path, bytes)| (*path, bytes.as_slice()))
        .collect();
      write_vpk(&base.join(format!("{id}_dir.vpk")), &files);
      manifest.mods.insert(
        (*id).into(),
        ProfileVpkManifestEntry {
          disabled_vpks: vec![format!("{id}_dir.vpk")],
          ..Default::default()
        },
      );
    }
    manifest.save(&base).unwrap();
    let history = temp.path().join("cache/vdata-history.bin");
    let context = ModHealthContext {
      citadel,
      base,
      app_data: temp.path().join("app-data"),
      overlay_path: temp
        .path()
        .join("game/citadel/dmm_localization_default")
        .join(OVERLAY_VPK_NAME),
      history: Some(history.clone()),
    };
    // Built without the check's learning code, from the tables' rows.
    let learned = |tables: &[(&str, &str)]| {
      let mut expected = VdataHistoryIndex::default();
      for (path, name) in tables {
        expected
          .record(path, 100, &Kv3Value::Object(rows(name)))
          .unwrap();
      }
      expected.to_bytes().unwrap()
    };
    let check = || {
      let progress = Mutex::new(Vec::new());
      let check = context
        .check(None, true, |update| progress.lock().unwrap().push(update))
        .unwrap();
      let report = &check.report;
      let mut checked: Vec<_> = report
        .mods
        .iter()
        .map(|health| health.mod_id.as_str())
        .collect();
      checked.sort_unstable();
      assert_eq!(checked, ["c", "d"], "failed mods are left unchecked");
      let works = report
        .mods
        .iter()
        .find(|health| health.mod_id == "c")
        .unwrap();
      assert_eq!(works.status, ModHealthStatus::Works);
      assert_eq!((works.repairs, works.warnings), (0, 0));
      assert!(works.symptoms.is_empty());
      assert!(works.fix_symptoms.is_empty());
      assert!(works.remaining_symptoms.is_empty());
      assert_eq!(works.source, ModHealthSource::Standalone);
      assert_eq!(works.game_build, Some(100));
      assert_eq!(status(report, "d"), Some(ModHealthStatus::NotCovered));
      assert_eq!(
        *progress.lock().unwrap(),
        (0..=4)
          .map(|checked| ModHealthProgress { checked, total: 4 })
          .collect::<Vec<_>>()
      );
      check.history_changed
    };

    // Only failed mods learned something new, so nothing is saved.
    fs::create_dir_all(history.parent().unwrap()).unwrap();
    fs::write(&history, learned(&[(third, "third")])).unwrap();
    assert!(!check());
    assert_eq!(fs::read(&history).unwrap(), learned(&[(third, "third")]));

    // A working mod learns something new, so the batch saves what every mod
    // learned before it failed: `second`, but not `first`, which `a` never
    // reached.
    fs::remove_file(&history).unwrap();
    assert!(check());
    assert_eq!(
      fs::read(&history).unwrap(),
      learned(&[(second, "second"), (third, "third")])
    );
  }

  #[test]
  fn analysed_results_stay_with_their_mod_and_progress_counts_up() {
    // Many instant results, so two workers are likely to interleave. With no
    // worker, as when the OS refuses every thread, the caller analyses them.
    let count = 4096;
    for workers in [0, MAX_WORKERS] {
      let observing = (0..count)
        .map(|index| {
          if index % 2 == 0 {
            Err(Error::ModInvalid(index.to_string()))
          } else {
            Ok(ObservedMod::Uncovered)
          }
        })
        .collect();
      let checked = Mutex::new(Vec::new());
      let results = analyse_on(workers, observing, &VdataHistoryIndex::default(), |done| {
        checked.lock().unwrap().push(done)
      });
      assert_eq!(results.len(), count, "{workers} workers");
      for (index, result) in results.iter().enumerate() {
        if index % 2 == 0 {
          assert!(
            matches!(result, Err(Error::ModInvalid(message)) if *message == index.to_string()),
            "result {index} belongs to another mod with {workers} workers"
          );
        } else {
          assert!(
            matches!(result, Ok((_, false))),
            "result {index} is not uncovered with {workers} workers"
          );
        }
      }
      assert_eq!(
        *checked.lock().unwrap(),
        (1..=count as u32).collect::<Vec<_>>(),
        "{workers} workers"
      );
    }
  }
}
