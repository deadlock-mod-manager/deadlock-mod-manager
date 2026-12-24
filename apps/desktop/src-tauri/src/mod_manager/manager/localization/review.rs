//! The player's applied compatibility review, kept apart from the repair
//! package. Library changes discard the package and its receipt, but a review
//! still answers the same questions while the inputs it covered are unchanged.

use super::receipt::REPAIR_REVISION;
use super::{LocalizationInputStamp, LocalizationOverlayPlanKey, LocalizationResolution};
use crate::errors::Error;
use crate::mod_manager::localization_overlay::asset_compatibility::{AssetWarning, WarningKind};
use crate::mod_manager::localization_overlay::vdata_compatibility::{DataWarning, WarningReason};
use crate::mod_manager::localization_overlay::{
  CompiledDataBaseline, LocalizationInputWarning, LocalizationOverlayAnalysis,
  LocalizationParseWarning, LocalizationSnapshotWarning,
};
use crate::mod_manager::vdata_history::BaselineStatus;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::{
  fs,
  path::{Path, PathBuf},
};

const REVIEW_NAME: &str = "compatibility-review.json";

/// What a review answered. Reuse requires every field to match, so a saved
/// review never answers a question the player was not asked.
#[derive(Debug, PartialEq, Serialize, Deserialize)]
pub(super) struct ReviewedInputs {
  revision: u32,
  /// Digest of every finding that paused for review, without absolute load
  /// priorities, so unrelated mods moving in the load order do not change it.
  subject: String,
  /// Stamps of each mod the findings name; `None` when its files were missing.
  mods: BTreeMap<String, Option<Vec<LocalizationInputStamp>>>,
  base_game: Vec<LocalizationInputStamp>,
  /// The game history compiled data was read against. The findings don't
  /// capture it, so a change reopens the review. Unset for text-only reviews.
  compiled_history: Option<CompiledHistory>,
}

#[derive(Debug, PartialEq, Serialize, Deserialize)]
struct CompiledHistory {
  observed: Option<String>,
  app_version: String,
}

#[derive(Serialize, Deserialize)]
pub(super) struct SavedReview {
  inputs: ReviewedInputs,
  resolutions: Vec<LocalizationResolution>,
}

#[derive(Serialize)]
struct Subject<'a> {
  conflicts: Vec<TextConflict<'a>>,
  compiled_conflicts: Vec<CompiledConflict<'a>>,
  input_warnings: &'a [LocalizationInputWarning],
  snapshot_warnings: &'a [LocalizationSnapshotWarning],
  parse_warnings: &'a [LocalizationParseWarning],
  model_warnings: Vec<&'a AssetWarning>,
  data_warnings: Vec<&'a DataWarning>,
  baselines: Vec<&'a CompiledDataBaseline>,
}

#[derive(Serialize)]
struct TextConflict<'a> {
  key: &'a str,
  vanilla_value: Option<&'a str>,
  /// In load order, which picks the recommended winner, so reordering these
  /// mods reopens the review.
  candidates: Vec<(&'a str, &'a str, &'a str)>,
}

#[derive(Serialize)]
struct CompiledConflict<'a> {
  key: &'a str,
  existed_in_vanilla: bool,
  candidates: Vec<(&'a str, &'a str)>,
}

impl ReviewedInputs {
  /// Describes what the review of `analysis` covers. `key` must be the plan's
  /// key after the build, so its history digest includes anything it learned.
  pub fn new(
    analysis: &LocalizationOverlayAnalysis,
    key: &LocalizationOverlayPlanKey,
  ) -> Result<Self, Error> {
    let model_warnings: Vec<_> = analysis
      .asset_warnings
      .iter()
      .filter(|warning| {
        warning.kind == WarningKind::OverlappingModel
          && !analysis.unloaded_models.contains(&warning.file_path)
      })
      .collect();
    let data_warnings: Vec<_> = analysis
      .data_warnings
      .iter()
      .filter(|warning| {
        matches!(
          warning.reason,
          WarningReason::CompetingDefinitions | WarningReason::UnreadableResource
        )
      })
      .collect();
    let text_contenders = analysis
      .conflicts
      .iter()
      .flat_map(|conflict| &conflict.candidates)
      .map(|candidate| candidate.mod_id.as_str());
    let compiled_contenders = analysis
      .compiled_data_conflicts
      .iter()
      .flat_map(|conflict| &conflict.candidates)
      .map(|candidate| candidate.mod_id.as_str());
    let mut involved: BTreeSet<&str> = text_contenders
      .chain(compiled_contenders)
      .chain(analysis.input_warnings.iter().map(|w| w.mod_id.as_str()))
      .chain(analysis.snapshot_warnings.iter().map(|w| w.mod_id.as_str()))
      .chain(analysis.parse_warnings.iter().map(|w| w.mod_id.as_str()))
      .chain(model_warnings.iter().map(|w| w.mod_id.as_str()))
      .chain(data_warnings.iter().map(|w| w.mod_id.as_str()))
      .chain(
        analysis
          .baselines
          .iter()
          .filter(|baseline| baseline.evidence.status != BaselineStatus::Matched)
          .map(|baseline| baseline.mod_id.as_str()),
      )
      .collect();
    // Model warnings name their other mods only in `detail` ("mod:archive" or
    // "mod id:"), so take every library mod it mentions. A false match only
    // adds a stamp: the review may reopen, but is never reused wrongly.
    for warning in &model_warnings {
      involved.extend(
        key
          .mods
          .iter()
          .map(|(mod_id, _)| mod_id.as_str())
          .filter(|mod_id| warning.detail.contains(&format!("{mod_id}:"))),
      );
    }
    // Every baseline of an involved mod, matched or not: learning can change
    // how its compiled files are read without changing the findings above.
    let baselines: Vec<_> = analysis
      .baselines
      .iter()
      .filter(|baseline| involved.contains(baseline.mod_id.as_str()))
      .collect();
    let compiled = !analysis.compiled_data_conflicts.is_empty()
      || !data_warnings.is_empty()
      || !baselines.is_empty();
    let subject = Subject {
      conflicts: analysis
        .conflicts
        .iter()
        .map(|conflict| TextConflict {
          key: &conflict.key,
          vanilla_value: conflict.vanilla_value.as_deref(),
          candidates: conflict
            .candidates
            .iter()
            .map(|candidate| {
              (
                candidate.mod_id.as_str(),
                candidate.source_vpk.as_str(),
                candidate.value.as_str(),
              )
            })
            .collect(),
        })
        .collect(),
      compiled_conflicts: analysis
        .compiled_data_conflicts
        .iter()
        .map(|conflict| CompiledConflict {
          key: &conflict.key,
          existed_in_vanilla: conflict.existed_in_vanilla,
          candidates: conflict
            .candidates
            .iter()
            .map(|candidate| (candidate.mod_id.as_str(), candidate.source_vpk.as_str()))
            .collect(),
        })
        .collect(),
      input_warnings: &analysis.input_warnings,
      snapshot_warnings: &analysis.snapshot_warnings,
      parse_warnings: &analysis.parse_warnings,
      model_warnings,
      data_warnings,
      baselines,
    };
    let subject = serde_json::to_vec(&subject).map_err(|error| {
      Error::InvalidInput(format!("Could not identify compatibility review: {error}"))
    })?;
    let mods = involved
      .into_iter()
      .map(|mod_id| (mod_id.to_owned(), mod_input_stamps(key, mod_id)))
      .collect();
    Ok(Self {
      revision: REPAIR_REVISION,
      subject: hex::encode(Sha256::digest(subject)),
      mods,
      base_game: key.base_game.clone(),
      compiled_history: compiled.then(|| CompiledHistory {
        observed: key.history_digest.clone(),
        app_version: env!("CARGO_PKG_VERSION").to_owned(),
      }),
    })
  }
}

fn mod_input_stamps(
  key: &LocalizationOverlayPlanKey,
  mod_id: &str,
) -> Option<Vec<LocalizationInputStamp>> {
  let mut archives = key
    .mods
    .iter()
    .filter(|(id, _)| id == mod_id)
    .map(|(_, stamps)| stamps);
  let mut stamps = archives.next()?.clone();
  for archive in archives {
    stamps.extend_from_slice(archive);
  }
  Some(stamps)
}

impl SavedReview {
  /// The saved choices when they were made for exactly these inputs.
  pub fn resolutions_for(self, inputs: &ReviewedInputs) -> Option<Vec<LocalizationResolution>> {
    (self.inputs == *inputs).then_some(self.resolutions)
  }
}

pub(super) fn path(overlay: &Path) -> PathBuf {
  overlay.with_file_name(REVIEW_NAME)
}

/// Loads the saved review. A missing or malformed file means the player has
/// not reviewed these mods, so review is asked again. Other read errors fail,
/// as they do for the receipt.
pub(super) fn load(overlay: &Path) -> Result<Option<SavedReview>, Error> {
  match fs::read(path(overlay)) {
    Ok(bytes) => Ok(
      serde_json::from_slice(&bytes)
        .inspect_err(|error| log::warn!("Ignoring unreadable compatibility review: {error}"))
        .ok(),
    ),
    Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
    Err(error) => Err(Error::io_context(
      "read compatibility review",
      &path(overlay),
      error,
    )),
  }
}

pub(super) fn save(
  overlay: &Path,
  inputs: ReviewedInputs,
  resolutions: &[LocalizationResolution],
) -> Result<(), Error> {
  let target = path(overlay);
  let review = SavedReview {
    inputs,
    resolutions: resolutions.to_vec(),
  };
  let bytes = serde_json::to_vec_pretty(&review).map_err(|error| {
    Error::ModInvalid(format!("Failed to record compatibility review: {error}"))
  })?;
  crate::mod_manager::atomic_file::write_bytes(&target, &bytes).map_err(|error| match error {
    Error::Io(error) => Error::io_context("save compatibility review", &target, error),
    error => error,
  })
}

pub(super) fn remove(overlay: &Path) -> Result<(), Error> {
  let path = path(overlay);
  match fs::remove_file(&path) {
    Ok(()) => Ok(()),
    Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
    Err(error) => Err(Error::io_context(
      "remove compatibility review",
      &path,
      error,
    )),
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::mod_manager::localization_overlay::{
    CompiledDataCandidate, CompiledDataConflict, LocalizationCandidate, LocalizationConflict,
  };
  use crate::mod_manager::vdata_history::BaselineEvidence;

  fn stamp(name: &str, length: u64) -> LocalizationInputStamp {
    LocalizationInputStamp {
      path: PathBuf::from(name),
      length,
      modified: None,
      digest: None,
    }
  }

  fn key(history: &str) -> LocalizationOverlayPlanKey {
    LocalizationOverlayPlanKey {
      output_path: PathBuf::from("dmm_localization_default/overlay_dir.vpk"),
      input_warnings: Vec::new(),
      unmanaged_vpks: Vec::new(),
      history_digest: Some(history.into()),
      compatibility_mod_ids: BTreeSet::new(),
      base_game: vec![stamp("game/pak01_dir.vpk", 1)],
      mods: ["first", "second", "plain"]
        .into_iter()
        .map(|id| (id.to_owned(), vec![stamp(id, 1)]))
        .collect(),
    }
  }

  fn text_conflict(candidates: &[(&str, usize)]) -> LocalizationConflict {
    LocalizationConflict {
      key: "custom\u{1f}shared_token".into(),
      file_path: "custom".into(),
      token: "shared_token".into(),
      vanilla_value: Some("Game".into()),
      candidates: candidates
        .iter()
        .map(|(mod_id, priority)| LocalizationCandidate {
          mod_id: (*mod_id).into(),
          source_vpk: format!("{mod_id}.vpk"),
          value: mod_id.to_uppercase(),
          priority: *priority,
        })
        .collect(),
    }
  }

  fn text_review(candidates: &[(&str, usize)]) -> LocalizationOverlayAnalysis {
    LocalizationOverlayAnalysis {
      conflicts: vec![text_conflict(candidates)],
      ..Default::default()
    }
  }

  fn baseline(mod_id: &str, build: u32) -> CompiledDataBaseline {
    CompiledDataBaseline {
      mod_id: mod_id.into(),
      source_vpk: format!("{mod_id}.vpk"),
      file_path: "scripts/abilities.vdata_c".into(),
      evidence: BaselineEvidence {
        status: BaselineStatus::Matched,
        build_versions: vec![build],
        comparable_rows: 3,
        changed_rows: 1,
      },
    }
  }

  fn compiled_review(first_build: u32, plain_build: u32) -> LocalizationOverlayAnalysis {
    LocalizationOverlayAnalysis {
      compiled_data_conflicts: vec![CompiledDataConflict {
        key: "compiled\u{1f}scripts/abilities.vdata_c\u{1f}row\u{1f}k:5:value".into(),
        file_path: "scripts/abilities.vdata_c".into(),
        row_name: "row".into(),
        field_path: "value".into(),
        existed_in_vanilla: true,
        candidates: ["first", "second"]
          .into_iter()
          .enumerate()
          .map(|(priority, mod_id)| CompiledDataCandidate {
            mod_id: mod_id.into(),
            source_vpk: format!("{mod_id}.vpk"),
            priority,
          })
          .collect(),
      }],
      baselines: vec![
        baseline("first", first_build),
        baseline("plain", plain_build),
      ],
      ..Default::default()
    }
  }

  fn inputs(
    analysis: &LocalizationOverlayAnalysis,
    key: &LocalizationOverlayPlanKey,
  ) -> ReviewedInputs {
    ReviewedInputs::new(analysis, key).unwrap()
  }

  #[test]
  fn text_reviews_ignore_unrelated_mods_load_positions_and_history() {
    let reviewed = inputs(
      &text_review(&[("first", 0), ("second", 1)]),
      &key("learned"),
    );
    let mut later = key("learned more");
    later.mods[2].1 = vec![stamp("plain", 2)];
    later.mods.push(("new".into(), vec![stamp("new", 1)]));
    assert_eq!(
      inputs(&text_review(&[("first", 4), ("second", 7)]), &later),
      reviewed
    );
  }

  #[test]
  fn reviews_cover_contender_order_their_files_and_the_game() {
    let reviewed = inputs(&text_review(&[("first", 0), ("second", 1)]), &key("h"));
    assert_ne!(
      inputs(&text_review(&[("second", 0), ("first", 1)]), &key("h")),
      reviewed,
      "the recommended winner follows load order"
    );
    let mut loser_changed = key("h");
    loser_changed.mods[1].1 = vec![stamp("second", 2)];
    assert_ne!(
      inputs(&text_review(&[("first", 0), ("second", 1)]), &loser_changed),
      reviewed
    );
    let mut loser_missing = key("h");
    loser_missing.mods.remove(1);
    assert_ne!(
      inputs(&text_review(&[("first", 0), ("second", 1)]), &loser_missing),
      reviewed
    );
    let mut game_changed = key("h");
    game_changed.base_game[0].length = 2;
    assert_ne!(
      inputs(&text_review(&[("first", 0), ("second", 1)]), &game_changed),
      reviewed
    );
  }

  #[test]
  fn overlap_reviews_cover_every_mod_the_warning_names() {
    let overlap = LocalizationOverlayAnalysis {
      asset_warnings: vec![AssetWarning {
        mod_id: "first".into(),
        source_vpk: "first.vpk".into(),
        file_path: "models/hero.vmdl_c".into(),
        kind: WarningKind::OverlappingModel,
        detail: "Load order uses first.vpk. Enabled archives providing this model: \
                 first:first.vpk, second:second.vpk. Original files mix this model with \
                 changed animation dependencies from another mod: mod plain: 1 dependency \
                 (animations/hero.vanim_c)."
          .into(),
      }],
      ..Default::default()
    };
    let reviewed = inputs(&overlap, &key("h"));
    for (index, id) in [(1, "second"), (2, "plain")] {
      let mut changed = key("h");
      changed.mods[index].1 = vec![stamp(id, 2)];
      assert_ne!(inputs(&overlap, &changed), reviewed, "{id} changed");
    }
    let mut unrelated = key("h");
    unrelated
      .mods
      .push(("other".into(), vec![stamp("other", 1)]));
    assert_eq!(inputs(&overlap, &unrelated), reviewed);
  }

  #[test]
  fn compiled_reviews_also_cover_learned_history_and_involved_baselines() {
    let reviewed = inputs(&compiled_review(1, 1), &key("h"));
    assert_eq!(
      inputs(&compiled_review(1, 2), &key("h")),
      reviewed,
      "an uninvolved mod's baseline is not part of the review"
    );
    assert_ne!(inputs(&compiled_review(2, 1), &key("h")), reviewed);
    assert_ne!(
      inputs(&compiled_review(1, 1), &key("learned since")),
      reviewed,
      "equal evidence can hide a changed history match"
    );
  }

  #[test]
  fn multi_archive_reviews_reopen_when_a_later_archive_changes() {
    let temp = tempfile::tempdir().unwrap();
    let overlay = temp.path().join("overlay_dir.vpk");
    let analysis = compiled_review(1, 1);
    let mut reviewed_key = key("h");
    reviewed_key.mods.push((
      "first".into(),
      vec![stamp("first-extra", 1), stamp("first-extra_000.vpk", 1)],
    ));
    save(&overlay, inputs(&analysis, &reviewed_key), &[]).unwrap();
    for change in ["size", "mtime", "companion", "removed", "reordered"] {
      let mut changed = reviewed_key.clone();
      match change {
        "size" => changed.mods[3].1[0].length = 2,
        "mtime" => changed.mods[3].1[0].modified = Some(std::time::UNIX_EPOCH),
        "companion" => changed.mods[3].1[1].length = 2,
        "removed" => {
          changed.mods.remove(3);
        }
        "reordered" => changed.mods.swap(0, 3),
        _ => unreachable!(),
      }
      assert!(
        load(&overlay)
          .unwrap()
          .unwrap()
          .resolutions_for(&inputs(&analysis, &changed))
          .is_none(),
        "{change} in a later archive must reopen the review"
      );
    }

    let saved = load(&overlay).unwrap().unwrap();
    assert_eq!(
      saved.inputs.mods["first"],
      Some(vec![
        stamp("first", 1),
        stamp("first-extra", 1),
        stamp("first-extra_000.vpk", 1),
      ])
    );

    let mut legacy_key = reviewed_key.clone();
    legacy_key.mods.pop();
    save(&overlay, inputs(&analysis, &legacy_key), &[]).unwrap();
    assert!(
      load(&overlay)
        .unwrap()
        .unwrap()
        .resolutions_for(&inputs(&analysis, &reviewed_key))
        .is_none(),
      "a legacy review covering only the first archive must reopen"
    );
  }

  #[test]
  fn multi_archive_reviews_survive_unrelated_mod_changes() {
    let temp = tempfile::tempdir().unwrap();
    let overlay = temp.path().join("overlay_dir.vpk");
    let analysis = compiled_review(1, 1);
    let mut reviewed_key = key("h");
    reviewed_key
      .mods
      .push(("first".into(), vec![stamp("first-extra", 1)]));
    save(&overlay, inputs(&analysis, &reviewed_key), &[]).unwrap();

    reviewed_key.mods[2].1[0].length = 2;
    assert_eq!(
      load(&overlay)
        .unwrap()
        .unwrap()
        .resolutions_for(&inputs(&analysis, &reviewed_key))
        .unwrap()
        .len(),
      0
    );
  }

  #[test]
  fn single_archive_saved_review_keeps_legacy_serialization() {
    let temp = tempfile::tempdir().unwrap();
    let overlay = temp.path().join("overlay_dir.vpk");
    let analysis = text_review(&[("first", 0), ("second", 1)]);
    save(&overlay, inputs(&analysis, &key("h")), &[]).unwrap();
    let legacy = r#"{
  "inputs": {
    "revision": 43,
    "subject": "8018256ea234530482784060ca261ba6fd459c8dda8691927dda3c4e0948b9d5",
    "mods": {
      "first": [
        {
          "path": "first",
          "length": 1,
          "modified": null,
          "digest": null
        }
      ],
      "second": [
        {
          "path": "second",
          "length": 1,
          "modified": null,
          "digest": null
        }
      ]
    },
    "base_game": [
      {
        "path": "game/pak01_dir.vpk",
        "length": 1,
        "modified": null,
        "digest": null
      }
    ],
    "compiled_history": null
  },
  "resolutions": []
}"#;
    assert_eq!(fs::read_to_string(path(&overlay)).unwrap(), legacy);
    assert!(
      serde_json::from_str::<SavedReview>(legacy)
        .unwrap()
        .resolutions_for(&inputs(&analysis, &key("h")))
        .is_some()
    );
  }

  #[test]
  fn saved_reviews_round_trip_and_answer_only_their_inputs() {
    let temp = tempfile::tempdir().unwrap();
    let overlay = temp.path().join("dmm_localization_default/overlay_dir.vpk");
    let analysis = text_review(&[("first", 0), ("second", 1)]);
    save(&overlay, inputs(&analysis, &key("h")), &[]).unwrap();
    let saved = load(&overlay).unwrap().unwrap();
    assert_eq!(
      saved
        .resolutions_for(&inputs(&analysis, &key("h")))
        .unwrap()
        .len(),
      0,
      "keeping the recommended order is a review too"
    );
    let saved = load(&overlay).unwrap().unwrap();
    assert!(
      saved
        .resolutions_for(&inputs(
          &text_review(&[("second", 0), ("first", 1)]),
          &key("h")
        ))
        .is_none()
    );
    fs::write(path(&overlay), b"partial json").unwrap();
    assert!(load(&overlay).unwrap().is_none());
    remove(&overlay).unwrap();
    remove(&overlay).unwrap();
    assert!(!path(&overlay).exists());
  }
}

/// Saved reviews through the mod manager: applying, library changes and launch.
#[cfg(test)]
mod applied_review_tests {
  use super::super::tests::{
    fix_mods, manager_with_gameinfo, refresh_repairs, test_manager, write_test_vpk, write_vpk,
  };
  use super::super::*;
  use crate::mod_manager::mod_health::FixModsStatus;

  const REVIEW_LOCALE: &str = "resource/localization/custom/custom_english.txt";

  fn review_text(tokens: &str) -> String {
    format!("\"lang\"\n{{\n\"Language\" \"English\"\n\"Tokens\"\n{{\n{tokens}\n}}\n}}\n")
  }

  fn write_review_vpk(path: &Path, value: &str, extra: &str) {
    let text = review_text(&format!("\"shared_token\" \"{value}\"\n{extra}"));
    write_vpk(path, &[(REVIEW_LOCALE, text.as_bytes())]);
  }

  /// Two fixed mods set the same game token differently, so fixing them needs
  /// a review. A third, plain mod is unrelated to it.
  fn manager_with_conflict() -> (tempfile::TempDir, ModManager) {
    let temp = tempfile::tempdir().unwrap();
    let mut manager = manager_with_gameinfo(temp.path());
    write_review_vpk(&temp.path().join("game/citadel/pak01_dir.vpk"), "Game", "");
    let base = manager.get_addons_path(None).unwrap();
    write_review_vpk(&base.join("pak01_dir.vpk"), "First", "");
    write_review_vpk(&base.join("pak02_dir.vpk"), "Second", "");
    write_test_vpk(&base.join("pak03_dir.vpk"));
    let mut manifest = ProfileVpkManifest::default();
    for (id, name) in [
      ("first", "pak01_dir.vpk"),
      ("second", "pak02_dir.vpk"),
      ("plain", "pak03_dir.vpk"),
    ] {
      manifest.mark_enabled(
        id,
        vec![name.into()],
        vec![name.into()],
        None,
        ShardIndex::FIRST,
      );
    }
    manifest.save(&base).unwrap();
    assert_eq!(
      fix_mods(&mut manager, vec!["first".into(), "second".into()])
        .unwrap()
        .status,
      FixModsStatus::ReviewRequired
    );
    (temp, manager)
  }

  /// Applies the review with `choice` (`load order`, `vanilla` or a mod ID)
  /// and returns the value the package must hold.
  fn apply_review(manager: &mut ModManager, choice: &str) -> String {
    let analysis = manager.analyze_localization_overlay(None, &[]).unwrap();
    let [conflict] = analysis.conflicts.as_slice() else {
      panic!("expected one conflict, got {:?}", analysis.conflicts);
    };
    let (resolutions, expected) = match choice {
      "load order" => (Vec::new(), conflict.candidates[0].value.clone()),
      "vanilla" => (
        vec![LocalizationResolution {
          conflict_key: conflict.key.clone(),
          winner_mod_id: None,
          winner_value: None,
          winner_source_vpk: None,
          use_vanilla: true,
        }],
        conflict.vanilla_value.clone().unwrap(),
      ),
      mod_id => {
        let candidate = conflict
          .candidates
          .iter()
          .find(|candidate| candidate.mod_id == mod_id)
          .unwrap();
        (
          vec![LocalizationResolution {
            conflict_key: conflict.key.clone(),
            winner_mod_id: Some(candidate.mod_id.clone()),
            winner_value: Some(candidate.value.clone()),
            winner_source_vpk: Some(candidate.source_vpk.clone()),
            use_vanilla: false,
          }],
          candidate.value.clone(),
        )
      }
    };
    let shared = std::cell::RefCell::new(&mut *manager);
    ModManager::apply_localization_overlay_unlocked(
      || {
        Ok(std::cell::RefMut::map(shared.borrow_mut(), |manager| {
          &mut **manager
        }))
      },
      None,
      resolutions,
      analysis.review_fingerprint,
      &|_| {},
    )
    .unwrap();
    assert_reviewed_package(manager, &expected);
    expected
  }

  fn assert_reviewed_package(manager: &ModManager, expected: &str) {
    use source2_model::vpk_extract::VpkArchive;
    let overlay = manager.localization_overlay_vpk_path(None).unwrap();
    let archive = VpkArchive::open(&overlay).expect("the reviewed package must be written");
    let text = String::from_utf8(archive.extract_entry(REVIEW_LOCALE).unwrap()).unwrap();
    assert!(
      text.contains(&format!("\"{expected}\"")),
      "package must keep the reviewed value {expected}: {text}"
    );
    let (_, _, key) = manager.localization_overlay_inputs(None).unwrap();
    assert!(
      receipt::load(&overlay)
        .unwrap()
        .unwrap()
        .is_current(&key)
        .unwrap()
    );
  }

  fn assert_review_required(manager: &ModManager, change: &str) {
    manager.invalidate_localization_overlay(None);
    let result = manager.prepare_localization_overlay_with_progress(None, true, || {});
    assert!(
      matches!(result, Err(Error::ModDataReviewRequired)),
      "{change}: {result:?}"
    );
    let overlay = manager.localization_overlay_vpk_path(None).unwrap();
    assert!(!overlay.exists());
    assert!(receipt::load(&overlay).unwrap().is_none());
  }

  #[test]
  fn reviewed_choices_survive_unrelated_library_changes() {
    for choice in ["load order", "second", "vanilla"] {
      let (temp, mut manager) = manager_with_conflict();
      let expected = apply_review(&mut manager, choice);

      manager.invalidate_localization_overlay(None);
      refresh_repairs(&mut manager, None).unwrap();
      assert_reviewed_package(&manager, &expected);

      manager.uninstall_mod("plain".into(), vec![], None).unwrap();
      refresh_repairs(&mut manager, None).unwrap();
      assert_reviewed_package(&manager, &expected);

      manager
        .install_mod(
          Mod {
            id: "plain".into(),
            name: "Plain mod".into(),
            is_map: false,
            installed_vpks: vec![],
            original_vpk_names: vec![],
            file_tree: None,
            install_order: None,
          },
          None,
        )
        .unwrap();
      refresh_repairs(&mut manager, None).unwrap();
      assert_reviewed_package(&manager, &expected);

      // The review outlives the manager, and launch reuses it like a refresh.
      drop(manager);
      let manager = test_manager(temp.path());
      manager.invalidate_localization_overlay(None);
      manager
        .prepare_localization_overlay_with_progress(None, true, || {})
        .unwrap();
      assert_reviewed_package(&manager, &expected);
    }
  }

  #[test]
  fn a_background_refresh_builds_a_plan_that_needs_review_only_once() {
    let (temp, mut manager) = manager_with_conflict();
    assert!(manager.begin_background_refresh(None).unwrap().is_none());
    // A download for a disabled mod invalidates without changing the inputs.
    manager.invalidate_localization_overlay(None);
    drop(manager);
    let mut manager = manager_with_gameinfo(temp.path());
    assert!(manager.begin_background_refresh(None).unwrap().is_none());

    assert!(matches!(
      manager.prepare_localization_overlay_with_progress(None, true, || {}),
      Err(Error::ModDataReviewRequired)
    ));
    assert_eq!(
      fix_mods(&mut manager, vec!["first".into()]).unwrap().status,
      FixModsStatus::ReviewRequired
    );

    let base = manager.get_addons_path(None).unwrap();
    write_review_vpk(&base.join("pak02_dir.vpk"), "Rewritten", "");
    assert!(manager.begin_background_refresh(None).unwrap().is_some());
  }

  #[test]
  fn fixing_mods_reuses_a_plan_only_for_the_inputs_it_was_built_from() {
    let (_temp, mut manager) = manager_with_conflict();
    let fixed = ["first".to_string()];
    let refresh = manager.begin_fix_mods(None, &fixed).unwrap().unwrap();
    assert!(refresh.plan.is_some());
    let (refresh, plan) = refresh.build(&|_| {}).unwrap();
    assert_eq!(
      manager.finish_fix_mods(refresh, plan).unwrap().status,
      FixModsStatus::ReviewRequired
    );

    let base = manager.get_addons_path(None).unwrap();
    write_review_vpk(&base.join("pak02_dir.vpk"), "Rewritten", "");
    let refresh = manager.begin_fix_mods(None, &fixed).unwrap().unwrap();
    assert!(refresh.plan.is_none());
  }

  #[test]
  fn a_refresh_replaces_the_package_of_other_inputs_with_a_review() {
    let (_temp, mut manager) = manager_with_conflict();
    let base = manager.get_addons_path(None).unwrap();
    let conflicting = ProfileVpkManifest::load(&base).unwrap();
    let mut resolved = conflicting.clone();
    resolved
      .mods
      .get_mut("second")
      .unwrap()
      .compatibility_enabled = false;
    resolved.save(&base).unwrap();
    refresh_repairs(&mut manager, None).unwrap();
    let overlay = manager.localization_overlay_vpk_path(None).unwrap();
    assert!(receipt::load(&overlay).unwrap().is_some());

    conflicting.save(&base).unwrap();
    refresh_repairs(&mut manager, None).unwrap();
    assert!(!overlay.exists());
    assert!(receipt::load(&overlay).unwrap().is_none());
  }

  #[test]
  fn a_saved_review_is_asked_again_when_what_it_covered_changes() {
    for change in [
      "new contender",
      "reordered contenders",
      "loser rewritten",
      "game rewritten",
      "missing mod",
    ] {
      let (temp, mut manager) = manager_with_conflict();
      apply_review(&mut manager, "load order");
      let base = manager.get_addons_path(None).unwrap();
      match change {
        // Only fixed mods take part in a review.
        "new contender" => {
          write_review_vpk(&base.join("pak04_dir.vpk"), "Third", "");
          let mut manifest = ProfileVpkManifest::load(&base).unwrap();
          manifest.mark_enabled(
            "third",
            vec!["pak04_dir.vpk".into()],
            vec![],
            None,
            ShardIndex::FIRST,
          );
          manifest
            .mods
            .get_mut("third")
            .unwrap()
            .compatibility_enabled = true;
          manifest.save(&base).unwrap();
        }
        "reordered contenders" => {
          manager
            .reorder_mods_by_remote_id(
              vec![
                ("second".into(), vec![], 0),
                ("first".into(), vec![], 1),
                ("plain".into(), vec![], 2),
              ],
              None,
            )
            .unwrap();
        }
        // Same conflicting value; only the losing mod's files changed.
        "loser rewritten" => {
          let analysis = manager.analyze_localization_overlay(None, &[]).unwrap();
          let loser = &analysis.conflicts[0].candidates[1];
          let (name, value) = if loser.mod_id == "first" {
            ("pak01_dir.vpk", "First")
          } else {
            ("pak02_dir.vpk", "Second")
          };
          write_review_vpk(&base.join(name), value, "\"other_token\" \"Other\"");
        }
        "game rewritten" => {
          write_review_vpk(
            &temp.path().join("game/citadel/pak01_dir.vpk"),
            "Game",
            "\"other_token\" \"Game other\"",
          );
        }
        // A new finding that pauses launch, beside the same conflict.
        "missing mod" => {
          let mut manifest = ProfileVpkManifest::load(&base).unwrap();
          manifest.mark_enabled(
            "missing",
            vec!["pak05_dir.vpk".into()],
            vec![],
            None,
            ShardIndex::FIRST,
          );
          manifest.save(&base).unwrap();
        }
        _ => unreachable!(),
      }
      assert_review_required(&manager, change);
    }
  }

  #[test]
  fn a_failed_apply_leaves_no_package_from_earlier_choices() {
    let (_temp, mut manager) = manager_with_conflict();
    apply_review(&mut manager, "first");
    let overlay = manager.localization_overlay_vpk_path(None).unwrap();
    // The earlier package stays current; make saving the new review fail.
    fs::remove_file(review::path(&overlay)).unwrap();
    fs::create_dir_all(review::path(&overlay)).unwrap();
    let analysis = manager.analyze_localization_overlay(None, &[]).unwrap();
    let second = analysis.conflicts[0]
      .candidates
      .iter()
      .find(|candidate| candidate.mod_id == "second")
      .unwrap();
    let resolutions = [LocalizationResolution {
      conflict_key: analysis.conflicts[0].key.clone(),
      winner_mod_id: Some(second.mod_id.clone()),
      winner_value: Some(second.value.clone()),
      winner_source_vpk: Some(second.source_vpk.clone()),
      use_vanilla: false,
    }];
    assert!(
      manager
        .write_reviewed_localization_overlay(None, &resolutions, &analysis.review_fingerprint)
        .is_err()
    );
    assert!(!overlay.exists());
    assert!(receipt::load(&overlay).unwrap().is_none());
  }

  #[test]
  fn invalid_choices_keep_the_saved_review() {
    let (_temp, mut manager) = manager_with_conflict();
    let expected = apply_review(&mut manager, "second");
    let analysis = manager.analyze_localization_overlay(None, &[]).unwrap();
    let invalid = [LocalizationResolution {
      conflict_key: "removed-conflict".into(),
      winner_mod_id: None,
      winner_value: None,
      winner_source_vpk: None,
      use_vanilla: true,
    }];
    assert!(
      manager
        .write_reviewed_localization_overlay(None, &invalid, &analysis.review_fingerprint)
        .is_err()
    );
    manager.invalidate_localization_overlay(None);
    manager
      .prepare_localization_overlay_with_progress(None, true, || {})
      .unwrap();
    assert_reviewed_package(&manager, &expected);
  }

  #[test]
  fn deleting_a_profile_removes_its_saved_review() {
    let (_temp, mut manager) = manager_with_conflict();
    apply_review(&mut manager, "load order");
    let overlay = manager.localization_overlay_vpk_path(None).unwrap();
    assert!(review::path(&overlay).is_file());
    manager.invalidate_localization_overlay(None);
    manager.delete_localization_overlay(None).unwrap();
    assert!(
      review::path(&overlay).is_file(),
      "removing the package keeps the player's review"
    );

    let profile = manager.get_addons_path(Some("other")).unwrap();
    fs::create_dir_all(&profile).unwrap();
    let other = manager
      .localization_overlay_vpk_path(Some("other"))
      .unwrap();
    fs::create_dir_all(other.parent().unwrap()).unwrap();
    fs::write(&other, b"package").unwrap();
    fs::write(review::path(&other), b"{}").unwrap();
    fs::write(pending_review::path(&other), b"pending").unwrap();
    manager
      .delete_profile_localization_overlay("other")
      .unwrap();
    assert!(!other.parent().unwrap().exists());

    // A review that can't be removed doesn't fail the deletion after its
    // shards are gone; the package is still removed.
    fs::create_dir_all(other.parent().unwrap()).unwrap();
    fs::write(&other, b"package").unwrap();
    fs::write(receipt::path(&other), b"{}").unwrap();
    fs::create_dir_all(review::path(&other).join("stuck")).unwrap();
    manager
      .delete_profile_localization_overlay("other")
      .unwrap();
    assert!(!other.exists());
    assert!(!receipt::path(&other).exists());
    assert!(review::path(&other).is_dir());
  }
}
