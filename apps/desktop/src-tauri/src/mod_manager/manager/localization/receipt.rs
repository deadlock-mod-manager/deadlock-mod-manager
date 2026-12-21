use super::{LocalizationOverlayPlanKey, LocalizationResolution};
use crate::errors::Error;
use crate::mod_manager::localization_overlay::asset_compatibility::{AssetRepair, AssetWarning};
use crate::mod_manager::localization_overlay::vdata_compatibility::{DataRepair, DataWarning};
use crate::mod_manager::localization_overlay::{
  LocalizationOverlayApplyResult, LocalizationOverlayPlan,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
  fs,
  io::Read,
  path::{Path, PathBuf},
  time::SystemTime,
};

// Increment when repair rules or output semantics change, so installed overlays are rebuilt.
pub(super) const REPAIR_REVISION: u32 = 43;
const RECEIPT_NAME: &str = "compatibility.json";

#[derive(Serialize, Deserialize)]
pub(super) struct OverlayReceipt {
  revision: u32,
  #[serde(default)]
  app_version: Option<String>,
  pub key: LocalizationOverlayPlanKey,
  pub resolutions: Vec<LocalizationResolution>,
  overlay_hash: Option<String>,
  #[serde(default)]
  overlay_len: Option<u64>,
  #[serde(default)]
  overlay_modified: Option<SystemTime>,
  repairs: Vec<AssetRepair>,
  warnings: Vec<AssetWarning>,
  animation_checks:
    Vec<crate::mod_manager::localization_overlay::animation_contract::AnimationDependencyCheck>,
  data_repairs: Vec<DataRepair>,
  data_warnings: Vec<DataWarning>,
  baselines: Vec<crate::mod_manager::localization_overlay::CompiledDataBaseline>,
}

pub(super) fn path(overlay: &Path) -> PathBuf {
  overlay.with_file_name(RECEIPT_NAME)
}

pub(super) fn load(overlay: &Path) -> Result<Option<OverlayReceipt>, Error> {
  match fs::read(path(overlay)) {
    Ok(bytes) => match serde_json::from_slice::<OverlayReceipt>(&bytes) {
      Ok(receipt)
        if receipt.revision == REPAIR_REVISION
          && receipt.app_version.as_deref() == Some(env!("CARGO_PKG_VERSION")) =>
      {
        Ok(Some(receipt))
      }
      _ => {
        log::info!("Rebuilding overlay with missing or outdated compatibility receipt");
        Ok(None)
      }
    },
    Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
    Err(error) => Err(Error::io_context(
      "read compatibility receipt",
      &path(overlay),
      error,
    )),
  }
}

fn digest(path: &Path) -> Result<Option<String>, Error> {
  let mut file = match fs::File::open(path) {
    Ok(file) => file,
    Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
    Err(error) => return Err(Error::io_context("read compatibility overlay", path, error)),
  };
  let mut hasher = Sha256::new();
  let mut buffer = vec![0u8; 256 * 1024];
  loop {
    let length = file
      .read(&mut buffer)
      .map_err(|error| Error::io_context("read compatibility overlay", path, error))?;
    if length == 0 {
      break;
    }
    hasher.update(&buffer[..length]);
  }
  Ok(Some(hex::encode(hasher.finalize())))
}

fn overlay_metadata(path: &Path) -> Result<Option<(u64, Option<SystemTime>)>, Error> {
  match fs::metadata(path) {
    Ok(meta) => Ok(Some((meta.len(), meta.modified().ok()))),
    Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
    Err(error) => Err(Error::io_context("inspect compatibility overlay", path, error)),
  }
}

impl OverlayReceipt {
  pub fn is_current(&self, key: &LocalizationOverlayPlanKey) -> Result<bool, Error> {
    Ok(self.key == *key && self.overlay_hash == digest(&key.output_path)?)
  }

  /// Fast check for frequent status polls (`get_mod_health`): validates key +
  /// overlay file size/mtime without re-hashing tens of MB on disk; falls back
  /// to full SHA-256 verification if metadata is absent or differs.
  pub fn is_current_fast(&self, key: &LocalizationOverlayPlanKey) -> Result<bool, Error> {
    if self.key != *key {
      return Ok(false);
    }
    match (
      &self.overlay_hash,
      self.overlay_len,
      self.overlay_modified,
      overlay_metadata(&key.output_path)?,
    ) {
      (None, _, _, None) => Ok(true),
      (Some(_), Some(len), Some(modified), Some((actual_len, Some(actual_modified))))
        if len == actual_len && modified == actual_modified =>
      {
        Ok(true)
      }
      _ => self.is_current(key),
    }
  }

  pub(super) fn log_reused(&self) {
    log::info!(
      revision = self.revision,
      has_overlay = self.overlay_hash.is_some(),
      asset_repairs = self.repairs.len(),
      data_repairs = self.data_repairs.len(),
      asset_warnings = self.warnings.len(),
      data_warnings = self.data_warnings.len();
      "Reused mod repair package"
    );
  }
}

pub(super) fn write(
  plan: &LocalizationOverlayPlan,
  key: LocalizationOverlayPlanKey,
  resolutions: &[LocalizationResolution],
) -> Result<LocalizationOverlayApplyResult, Error> {
  let output = key.output_path.clone();
  let started = std::time::Instant::now();
  let result = write_inner(plan, key, resolutions).map_err(|error| match error {
    Error::Io(error) => Error::io_context("save compatibility files beside", &output, error),
    error => error,
  })?;
  log::info!(
    revision = REPAIR_REVISION,
    has_overlay = result.has_overlay,
    packed_files = result.packed_files,
    tokens = result.applied_tokens,
    compiled_rows = result.applied_compiled_rows,
    asset_repairs = plan.analysis.asset_repairs.len(),
    data_repairs = result.data_repairs.len(),
    asset_warnings = plan.analysis.asset_warnings.len(),
    data_warnings = result.data_warnings.len(),
    duration_ms = started.elapsed().as_millis();
    "Saved mod repair package"
  );
  Ok(result)
}

fn write_inner(
  plan: &LocalizationOverlayPlan,
  key: LocalizationOverlayPlanKey,
  resolutions: &[LocalizationResolution],
) -> Result<LocalizationOverlayApplyResult, Error> {
  let output = &key.output_path;
  let parent = output
    .parent()
    .ok_or_else(|| Error::InvalidInput("Overlay has no parent directory".into()))?
    .to_path_buf();
  fs::create_dir_all(&parent)?;
  // The packer replaces this path; an open handle can block replacement on Windows.
  let staged = tempfile::NamedTempFile::new_in(&parent)?.into_temp_path();
  let mut result = plan.write(&staged, resolutions)?;
  let overlay_hash = if result.has_overlay {
    digest(&staged)?
  } else {
    None
  };
  if result.has_overlay {
    crate::mod_manager::atomic_file::replace_staged(staged, output)?;
    result.output_path = Some(output.display().to_string());
  } else if output.is_file() {
    fs::remove_file(output)?;
  }
  let (overlay_len, overlay_modified) = match overlay_metadata(output)? {
    Some((len, modified)) => (Some(len), modified),
    None => (None, None),
  };
  let receipt = OverlayReceipt {
    revision: REPAIR_REVISION,
    app_version: Some(env!("CARGO_PKG_VERSION").to_owned()),
    overlay_hash,
    overlay_len,
    overlay_modified,
    key,
    resolutions: resolutions.to_vec(),
    repairs: plan.analysis.asset_repairs.clone(),
    warnings: plan.analysis.asset_warnings.clone(),
    animation_checks: plan.analysis.animation_checks.clone(),
    data_repairs: result.data_repairs.clone(),
    data_warnings: result.data_warnings.clone(),
    baselines: plan.analysis.baselines.clone(),
  };
  let receipt_bytes = serde_json::to_vec_pretty(&receipt).map_err(|error| {
    Error::ModInvalid(format!("Failed to record overlay compatibility: {error}"))
  })?;
  if let Err(error) =
    crate::mod_manager::atomic_file::write_bytes(&path(&receipt.key.output_path), &receipt_bytes)
  {
    // Avoid leaving an unreceipted overlay on disk where gameinfo.gi would mount it.
    if result.has_overlay {
      let _ = fs::remove_file(&receipt.key.output_path);
    }
    return Err(error);
  }
  Ok(result)
}

pub(super) fn remove(overlay: &Path) -> Result<(), Error> {
  for path in [overlay.to_path_buf(), path(overlay)] {
    match fs::remove_file(&path) {
      Ok(()) => {}
      Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
      Err(error) => return Err(Error::io_context("remove compatibility file", &path, error)),
    }
  }
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::mod_manager::localization_overlay::{LocalizationModInput, OVERLAY_VPK_NAME};

  fn key(root: &Path) -> LocalizationOverlayPlanKey {
    LocalizationOverlayPlanKey {
      output_path: root.join(OVERLAY_VPK_NAME),
      input_warnings: Vec::new(),
      unmanaged_vpks: Vec::new(),
      history_digest: None,
      compatibility_mod_ids: Default::default(),
      base_game: Vec::new(),
      mods: Vec::new(),
    }
  }

  #[test]
  fn receipts_require_matching_inputs_revision_and_overlay_bytes() {
    let temp = tempfile::tempdir().unwrap();
    let key = key(temp.path());
    fs::write(&key.output_path, b"overlay").unwrap();
    assert!(load(&key.output_path).unwrap().is_none());
    let mut receipt = OverlayReceipt {
      revision: REPAIR_REVISION,
      app_version: Some(env!("CARGO_PKG_VERSION").to_owned()),
      overlay_hash: digest(&key.output_path).unwrap(),
      overlay_len: None,
      overlay_modified: None,
      key: key.clone(),
      resolutions: Vec::new(),
      repairs: Vec::new(),
      warnings: Vec::new(),
      animation_checks: Vec::new(),
      data_repairs: Vec::new(),
      data_warnings: Vec::new(),
      baselines: Vec::new(),
    };
    assert!(receipt.is_current(&key).unwrap());
    let mut changed = key.clone();
    changed.mods.push(("new-mod".into(), Vec::new()));
    assert!(!receipt.is_current(&changed).unwrap());
    fs::write(&key.output_path, b"corrupt").unwrap();
    assert!(!receipt.is_current(&key).unwrap());
    receipt.revision += 1;
    fs::write(
      path(&key.output_path),
      serde_json::to_vec(&receipt).unwrap(),
    )
    .unwrap();
    assert!(load(&key.output_path).unwrap().is_none());
    fs::write(path(&key.output_path), b"partial json").unwrap();
    assert!(load(&key.output_path).unwrap().is_none());
  }

  #[test]
  fn nonempty_plan_publishes_and_replaces_overlay_with_current_receipt() {
    use source2_model::vpk_extract::VpkArchive;

    const ENTRY: &str = "resource/localization/citadel_heroes/citadel_heroes_english.txt";
    let temp = tempfile::tempdir().unwrap();
    let source = temp.path().join("source");
    let entry = source.join(ENTRY);
    fs::create_dir_all(entry.parent().unwrap()).unwrap();
    let mod_vpk = temp.path().join("mod_dir.vpk");
    let game = temp.path().join("citadel");
    fs::create_dir_all(&game).unwrap();
    let key = key(&game.join("dmm_localization_default"));

    for value in ["First name", "Updated name"] {
      fs::write(
        &entry,
        format!(r#""lang" {{ "Language" "English" "Tokens" {{ "hero_name" "{value}" }} }}"#),
      )
      .unwrap();
      vpkmanager::pack_directory(&source, &mod_vpk).unwrap();
      let plan = LocalizationOverlayPlan::build(
        &game,
        &[LocalizationModInput {
          mod_id: "test-mod".into(),
          vpks: vec![mod_vpk.clone()],
        }],
      )
      .unwrap();
      let result = write(&plan, key.clone(), &[]).unwrap();
      assert!(result.has_overlay);
      assert_eq!(
        result.output_path,
        Some(key.output_path.display().to_string())
      );
      assert_eq!(result.packed_files, 1);
      let archive = VpkArchive::open(&key.output_path).unwrap();
      let bytes = archive.extract_entry(ENTRY).unwrap();
      assert!(String::from_utf8(bytes).unwrap().contains(value));
      assert!(
        load(&key.output_path)
          .unwrap()
          .unwrap()
          .is_current(&key)
          .unwrap()
      );
      assert!(
        load(&key.output_path)
          .unwrap()
          .unwrap()
          .is_current_fast(&key)
          .unwrap()
      );
      assert_eq!(
        fs::read_dir(key.output_path.parent().unwrap())
          .unwrap()
          .count(),
        2
      );
    }
  }

  #[test]
  fn empty_plan_removes_old_overlay_and_records_a_current_receipt() {
    let temp = tempfile::tempdir().unwrap();
    let key = key(temp.path());
    fs::write(&key.output_path, b"stale").unwrap();
    let plan =
      LocalizationOverlayPlan::build(temp.path(), &Vec::<LocalizationModInput>::new()).unwrap();
    let result = write(&plan, key.clone(), &[]).unwrap();
    assert!(!result.has_overlay);
    assert!(!key.output_path.exists());
    assert!(
      load(&key.output_path)
        .unwrap()
        .unwrap()
        .is_current(&key)
        .unwrap()
    );
    remove(&key.output_path).unwrap();
    assert!(!path(&key.output_path).exists());
  }
}
