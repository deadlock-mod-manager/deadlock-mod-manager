use super::*;

fn mod_entries(mod_id: &str, rank: LoadRank, files: &[(&str, &str)]) -> ModEntries {
  ModEntries {
    mod_id: mod_id.to_string(),
    rank,
    files: files
      .iter()
      .map(|(path, crc)| (path.to_string(), crc.to_string()))
      .collect(),
  }
}

fn paths(conflict: &ModConflict) -> Vec<&str> {
  conflict
    .files
    .iter()
    .map(|file| file.path.as_str())
    .collect()
}

#[test]
fn reports_shared_paths_with_the_first_loaded_mod_as_winner() {
  let mods = [
    mod_entries(
      "b",
      (1, 2),
      &[("models/hat.vmdl_c", "1"), ("models/pants.vmdl_c", "2")],
    ),
    mod_entries(
      "a",
      (1, 1),
      &[("models/hat.vmdl_c", "3"), ("models/jacket.vmdl_c", "4")],
    ),
  ];

  let result = find_conflicts(&mods, &ConflictIgnores::default());

  assert_eq!(result.conflicts.len(), 1);
  let conflict = &result.conflicts[0];
  assert_eq!(conflict.winner, "a");
  assert_eq!(conflict.loser, "b");
  assert_eq!(paths(conflict), ["models/hat.vmdl_c"]);
  assert_eq!(conflict.severity, ConflictSeverity::Critical);
}

#[test]
fn earlier_shard_wins_over_lower_pak_number() {
  let mods = [
    mod_entries("late", (2, 1), &[("sounds/a.vsnd_c", "1")]),
    mod_entries("early", (1, 40), &[("sounds/a.vsnd_c", "2")]),
  ];

  let result = find_conflicts(&mods, &ConflictIgnores::default());

  assert_eq!(result.conflicts[0].winner, "early");
}

#[test]
fn identical_contents_are_not_a_conflict() {
  let mods = [
    mod_entries("a", (1, 1), &[("materials/x.vmat_c", "abcd")]),
    mod_entries("b", (1, 2), &[("materials/x.vmat_c", "abcd")]),
  ];

  let result = find_conflicts(&mods, &ConflictIgnores::default());

  assert!(result.conflicts.is_empty());
  assert!(result.ignored.is_empty());
}

#[test]
fn packer_noise_is_not_a_conflict() {
  let noise = [
    ("addoninfo.txt", "1"),
    ("readme.txt", "1"),
    ("docs/credits.md", "1"),
    ("panorama/image_compiler.vdata_c", "1"),
    ("materials/default/default_color_tga_1.vtex_c", "1"),
  ];
  let other_noise: Vec<(&str, &str)> = noise.iter().map(|(path, _)| (*path, "2")).collect();
  let mods = [
    mod_entries("a", (1, 1), &noise),
    mod_entries("b", (1, 2), &other_noise),
  ];

  assert!(
    find_conflicts(&mods, &ConflictIgnores::default())
      .conflicts
      .is_empty()
  );
}

#[test]
fn files_are_ranked_by_severity() {
  let shared = [
    ("sounds/a.vsnd_c", "1"),
    ("materials/a.vmat_c", "1"),
    ("models/a.vmdl_c", "1"),
  ];
  let other: Vec<(&str, &str)> = shared.iter().map(|(path, _)| (*path, "2")).collect();
  let mods = [
    mod_entries("a", (1, 1), &shared),
    mod_entries("b", (1, 2), &other),
  ];

  let result = find_conflicts(&mods, &ConflictIgnores::default());

  assert_eq!(
    paths(&result.conflicts[0]),
    ["models/a.vmdl_c", "materials/a.vmat_c", "sounds/a.vsnd_c"]
  );
}

#[test]
fn three_mods_on_one_path_report_every_pair() {
  let mods = [
    mod_entries("a", (1, 1), &[("x.vmat_c", "1")]),
    mod_entries("b", (1, 2), &[("x.vmat_c", "2")]),
    mod_entries("c", (1, 3), &[("x.vmat_c", "3")]),
  ];

  let result = find_conflicts(&mods, &ConflictIgnores::default());

  assert_eq!(result.conflicts.len(), 3);
}

fn two_mods_sharing(paths: &[&str]) -> [ModEntries; 2] {
  let a: Vec<(&str, &str)> = paths.iter().map(|path| (*path, "1")).collect();
  let b: Vec<(&str, &str)> = paths.iter().map(|path| (*path, "2")).collect();
  [mod_entries("a", (1, 1), &a), mod_entries("b", (1, 2), &b)]
}

#[test]
fn ignored_pair_moves_to_ignored_list_with_every_file() {
  let mods = two_mods_sharing(&["x.vmat_c", "y.vmat_c"]);
  let mut ignores = ConflictIgnores::default();
  ignores.apply(ConflictIgnoreAction::IgnorePair {
    mod_a: "b".into(),
    mod_b: "a".into(),
  });

  let result = find_conflicts(&mods, &ignores);

  assert!(result.conflicts.is_empty());
  assert_eq!(
    result.ignored[0].ignore_reason,
    Some(ConflictIgnoreReason::Pair)
  );
  assert_eq!(result.ignored[0].files.len(), 2);
}

#[test]
fn ignored_mod_hides_its_conflicts() {
  let mods = two_mods_sharing(&["x.vmat_c"]);
  let mut ignores = ConflictIgnores::default();
  ignores.apply(ConflictIgnoreAction::IgnoreMod { mod_id: "b".into() });

  let result = find_conflicts(&mods, &ignores);

  assert!(result.conflicts.is_empty());
  assert_eq!(
    result.ignored[0].ignore_reason,
    Some(ConflictIgnoreReason::Mod)
  );
}

#[test]
fn pair_file_ignores_only_apply_to_that_pair() {
  let mut mods = Vec::from(two_mods_sharing(&["x.vmat_c", "y.vmat_c"]));
  mods.push(mod_entries("c", (1, 3), &[("x.vmat_c", "3")]));
  let mut ignores = ConflictIgnores::default();
  ignores.apply(ConflictIgnoreAction::IgnorePairFile {
    mod_a: "a".into(),
    mod_b: "b".into(),
    path: "X.vmat_c".into(),
  });

  let result = find_conflicts(&mods, &ignores);

  let ab = result
    .conflicts
    .iter()
    .find(|c| c.winner == "a" && c.loser == "b")
    .unwrap();
  assert_eq!(paths(ab), ["y.vmat_c"]);
  let ac = result
    .conflicts
    .iter()
    .find(|c| c.winner == "a" && c.loser == "c")
    .unwrap();
  assert_eq!(paths(ac), ["x.vmat_c"]);
  assert_eq!(result.ignored.len(), 1);
  let ignored = &result.ignored[0];
  assert_eq!(
    (ignored.winner.as_str(), ignored.loser.as_str()),
    ("a", "b")
  );
  assert_eq!(paths(ignored), ["x.vmat_c"]);
}

#[test]
fn ignoring_every_file_of_a_pair_moves_it_to_ignored() {
  let mods = two_mods_sharing(&["x.vmat_c"]);
  let mut ignores = ConflictIgnores::default();
  ignores.apply(ConflictIgnoreAction::IgnorePairFile {
    mod_a: "a".into(),
    mod_b: "b".into(),
    path: "x.vmat_c".into(),
  });

  let result = find_conflicts(&mods, &ignores);

  assert!(result.conflicts.is_empty());
  assert_eq!(
    result.ignored[0].ignore_reason,
    Some(ConflictIgnoreReason::Files)
  );
  assert_eq!(paths(&result.ignored[0]), ["x.vmat_c"]);

  ignores.apply(ConflictIgnoreAction::UnignorePair {
    mod_a: "b".into(),
    mod_b: "a".into(),
  });
  assert_eq!(find_conflicts(&mods, &ignores).conflicts.len(), 1);
}

#[test]
fn partly_ignored_pair_lists_its_ignored_files_so_they_can_be_restored() {
  let mods = two_mods_sharing(&["hat.vmdl_c", "notes.txt", "pants.vmat_c"]);
  let mut ignores = ConflictIgnores::default();
  ignores.apply(ConflictIgnoreAction::IgnorePairFile {
    mod_a: "a".into(),
    mod_b: "b".into(),
    path: "hat.vmdl_c".into(),
  });
  // Saved for a file the pair no longer shares.
  ignores.apply(ConflictIgnoreAction::IgnorePairFile {
    mod_a: "a".into(),
    mod_b: "b".into(),
    path: "old.vmat_c".into(),
  });

  let result = find_conflicts(&mods, &ignores);

  assert_eq!(result.conflicts.len(), 1);
  assert_eq!(paths(&result.conflicts[0]), ["pants.vmat_c", "notes.txt"]);
  // The ignored model doesn't count toward the files that still conflict.
  assert_eq!(result.conflicts[0].severity, ConflictSeverity::Normal);
  assert_eq!(result.ignored.len(), 1);
  let ignored = &result.ignored[0];
  assert_eq!(
    (ignored.winner.as_str(), ignored.loser.as_str()),
    ("a", "b")
  );
  assert_eq!(ignored.ignore_reason, Some(ConflictIgnoreReason::Files));
  assert_eq!(paths(ignored), ["hat.vmdl_c"]);
  assert_eq!(ignored.severity, ConflictSeverity::Critical);

  ignores.apply(ConflictIgnoreAction::UnignorePair {
    mod_a: "b".into(),
    mod_b: "a".into(),
  });
  let restored = find_conflicts(&mods, &ignores);
  assert!(restored.ignored.is_empty());
  assert_eq!(restored.conflicts.len(), 1);
  assert_eq!(restored.conflicts[0].files.len(), 3);
  assert!(ignores.pair_files.is_empty());
}

#[test]
fn ignoring_a_partly_ignored_pair_lists_it_once() {
  let mods = two_mods_sharing(&["x.vmat_c", "y.vmat_c"]);
  let mut ignores = ConflictIgnores::default();
  ignores.apply(ConflictIgnoreAction::IgnorePairFile {
    mod_a: "a".into(),
    mod_b: "b".into(),
    path: "x.vmat_c".into(),
  });
  ignores.apply(ConflictIgnoreAction::IgnorePair {
    mod_a: "a".into(),
    mod_b: "b".into(),
  });

  let result = find_conflicts(&mods, &ignores);

  assert!(result.conflicts.is_empty());
  assert_eq!(result.ignored.len(), 1);
  assert_eq!(
    result.ignored[0].ignore_reason,
    Some(ConflictIgnoreReason::Pair)
  );
  assert_eq!(paths(&result.ignored[0]), ["x.vmat_c", "y.vmat_c"]);
}

#[test]
fn ignores_for_files_no_longer_shared_are_not_listed() {
  let mods = two_mods_sharing(&["x.vmat_c"]);
  let mut ignores = ConflictIgnores::default();
  ignores.apply(ConflictIgnoreAction::IgnorePairFile {
    mod_a: "a".into(),
    mod_b: "b".into(),
    path: "old.vmat_c".into(),
  });

  let result = find_conflicts(&mods, &ignores);

  assert_eq!(result.conflicts.len(), 1);
  assert_eq!(paths(&result.conflicts[0]), ["x.vmat_c"]);
  assert!(result.ignored.is_empty());
}

#[test]
fn ignore_actions_deserialize_from_the_frontend_shape() {
  let action: ConflictIgnoreAction =
    serde_json::from_str(r#"{"type":"ignorePairFile","modA":"a","modB":"b","path":"x"}"#).unwrap();
  assert!(matches!(
    action,
    ConflictIgnoreAction::IgnorePairFile { .. }
  ));
}

mod on_disk {
  use super::*;
  use crate::mod_manager::shard::ShardIndex;

  fn write_vpk(dir: &Path, name: &str, files: &[(&str, &str)]) {
    let source = tempfile::tempdir().unwrap();
    for (path, contents) in files {
      let file = source.path().join(path);
      fs::create_dir_all(file.parent().unwrap()).unwrap();
      fs::write(file, contents).unwrap();
    }
    vpkmanager::pack_directory(source.path(), &dir.join(name)).unwrap();
  }

  #[test]
  fn only_the_selected_mods_own_unreadable_pak_blocks_enabling_it() {
    let root = tempfile::tempdir().unwrap();
    let base_dir = root.path().join("citadel").join("addons");
    fs::create_dir_all(&base_dir).unwrap();
    let base = ProfileBase::new(&base_dir).unwrap();
    let hat = |contents| [("models/hat.vmdl_c", contents)];
    fs::write(base_dir.join("pak01_dir.vpk"), b"no pak").unwrap();
    write_vpk(&base_dir, "pak02_dir.vpk", &hat("other hat"));
    write_vpk(&base_dir, "new_hat.vpk", &hat("new hat"));
    let mut manifest = ProfileVpkManifest::default();
    for (id, vpk) in [("damaged", "pak01_dir.vpk"), ("skin", "pak02_dir.vpk")] {
      manifest.mark_enabled(
        id,
        vec![vpk.to_string()],
        Vec::new(),
        None,
        ShardIndex::FIRST,
      );
    }

    let selected = ["new_hat.vpk".to_string()];
    let conflicts = activation_conflicts(&base, &manifest, "new", &selected, &[]).unwrap();
    assert_eq!(conflicts, ["skin"]);

    fs::write(base_dir.join("new_hat.vpk"), b"no pak").unwrap();
    activation_conflicts(&base, &manifest, "new", &selected, &[]).unwrap_err();
  }

  #[test]
  fn files_other_than_models_block_enabling_only_between_mods_of_one_hero() {
    let root = tempfile::tempdir().unwrap();
    let base_dir = root.path().join("citadel").join("addons");
    fs::create_dir_all(&base_dir).unwrap();
    let base = ProfileBase::new(&base_dir).unwrap();
    let texture = "materials/mina/body.vtex_c";
    let mut manifest = ProfileVpkManifest::default();
    for (id, vpk, path, contents) in [
      ("recolor", "pak01_dir.vpk", texture, "red"),
      (
        "voice",
        "pak02_dir.vpk",
        "sounds/mina/hello.vsnd_c",
        "hello",
      ),
      ("other_hero", "pak03_dir.vpk", texture, "green"),
    ] {
      write_vpk(&base_dir, vpk, &[(path, contents), ("readme.txt", id)]);
      manifest.mark_enabled(
        id,
        vec![vpk.to_string()],
        Vec::new(),
        None,
        ShardIndex::FIRST,
      );
    }
    write_vpk(
      &base_dir,
      "new_skin.vpk",
      &[(texture, "blue"), ("readme.txt", "new")],
    );

    let conflicts = activation_conflicts(
      &base,
      &manifest,
      "new",
      &["new_skin.vpk".to_string()],
      &["recolor".to_string(), "voice".to_string()],
    )
    .unwrap();
    assert_eq!(conflicts, ["recolor"]);
  }

  #[test]
  fn a_mod_swapped_into_another_mods_pak_name_is_compared_by_its_own_files() {
    let root = tempfile::tempdir().unwrap();
    let base_dir = root.path().join("citadel").join("addons");
    fs::create_dir_all(&base_dir).unwrap();
    let base = ProfileBase::new(&base_dir).unwrap();
    let enabled = base_dir.join("pak01_dir.vpk");
    let modified = SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1_700_000_000);
    for (name, contents) in [("pak01_dir.vpk", "one"), ("two.vpk", "two")] {
      write_vpk(&base_dir, name, &[("models/hat.vmdl_c", contents)]);
      fs::File::options()
        .write(true)
        .open(base_dir.join(name))
        .unwrap()
        .set_modified(modified)
        .unwrap();
    }
    let enable = |id: &str| {
      let mut manifest = ProfileVpkManifest::default();
      manifest.mark_enabled(
        id,
        vec!["pak01_dir.vpk".to_string()],
        Vec::new(),
        None,
        ShardIndex::FIRST,
      );
      manifest
    };
    let conflicts_with = |manifest: &ProfileVpkManifest, id: &str, vpk: &str| {
      activation_conflicts(&base, manifest, id, &[vpk.to_string()], &[]).unwrap()
    };
    assert_eq!(conflicts_with(&enable("one"), "two", "two.vpk"), ["one"]);

    fs::rename(&enabled, base_dir.join("one.vpk")).unwrap();
    fs::rename(base_dir.join("two.vpk"), &enabled).unwrap();

    assert_eq!(conflicts_with(&enable("two"), "one", "one.vpk"), ["two"]);
  }

  #[test]
  fn detects_conflicts_from_the_profile_manifest() {
    let root = tempfile::tempdir().unwrap();
    let base_dir = root.path().join("citadel").join("addons").join("profile");
    fs::create_dir_all(&base_dir).unwrap();
    let base = ProfileBase::new(&base_dir).unwrap();

    write_vpk(
      &base_dir,
      "pak01_dir.vpk",
      &[
        ("models/hat.vmdl_c", "hat a"),
        ("models/jacket.vmdl_c", "jacket"),
      ],
    );
    write_vpk(
      &base_dir,
      "pak02_dir.vpk",
      &[
        ("models/hat.vmdl_c", "hat b"),
        ("models/pants.vmdl_c", "pants"),
      ],
    );
    write_vpk(
      &base_dir,
      "pak03_dir.vpk",
      &[("models/hat.vmdl_c", "hat a")],
    );
    write_vpk(
      &base_dir,
      "mod-d_pak04_dir.vpk",
      &[("models/hat.vmdl_c", "hat d")],
    );

    let mut manifest = ProfileVpkManifest::default();
    for (id, vpk) in [
      ("mod-a", "pak01_dir.vpk"),
      ("mod-b", "pak02_dir.vpk"),
      ("mod-c", "pak03_dir.vpk"),
    ] {
      manifest.mark_enabled(
        id,
        vec![vpk.to_string()],
        Vec::new(),
        None,
        ShardIndex::FIRST,
      );
    }
    manifest
      .mods
      .entry("mod-d".to_string())
      .or_default()
      .disabled_vpks = vec!["mod-d_pak04_dir.vpk".to_string()];
    manifest.save(&base_dir).unwrap();

    let result = detect_profile_conflicts(&base).unwrap();

    let pairs: Vec<(&str, &str)> = result
      .conflicts
      .iter()
      .map(|c| (c.winner.as_str(), c.loser.as_str()))
      .collect();
    assert_eq!(pairs.len(), 2, "{pairs:?}");
    assert!(pairs.contains(&("mod-a", "mod-b")));
    assert!(pairs.contains(&("mod-b", "mod-c")));

    update_profile_conflict_ignores(
      &base,
      vec![ConflictIgnoreAction::IgnoreMod {
        mod_id: "mod-b".into(),
      }],
    )
    .unwrap();
    let result = detect_profile_conflicts(&base).unwrap();
    assert!(result.conflicts.is_empty());
    assert_eq!(result.ignored.len(), 2);
  }
}
