use super::*;

#[test]
fn the_original_maps_hash_is_reused_while_its_size_and_time_match() {
  let fixture = fixture();
  let skin = fixture.skin(None, "100", HERO);
  fixture.apply_hideout(None, &[skin]);
  let original = original_map(&fixture.game, SquadsOverlayMap::DlHideout);
  let mut record = Record::load(&fixture.record).unwrap();
  let hash = record.skin_hashes.get_mut(&original).unwrap();
  let real = std::mem::replace(&mut hash.sha256, "cached".into());

  assert_eq!(record.file_sha256(&original).unwrap(), "cached");
  fs::OpenOptions::new()
    .write(true)
    .open(&original)
    .unwrap()
    .set_modified(SystemTime::now() + std::time::Duration::from_secs(60))
    .unwrap();
  assert_eq!(record.file_sha256(&original).unwrap(), real);
}

/// A record written before generations existed still loads.
#[test]
fn a_record_without_a_generation_loads() {
  let fixture = fixture();
  fs::create_dir_all(fixture.record.parent().unwrap()).unwrap();
  fs::write(&fixture.record, br#"{"maps":{},"skinHashes":{}}"#).unwrap();
  let record = Record::load(&fixture.record).unwrap();
  assert_eq!(
    (record.generation, record.generation_content.as_str()),
    (0, "")
  );
}

/// Builds without the sandbox map read `maps` strictly: its state stays out.
#[test]
fn the_sandbox_is_written_beside_the_maps_and_read_back() {
  let fixture = fixture();
  let mut record = Record::default();
  for map in SquadsOverlayMap::ALL {
    record
      .map(map)
      .installed
      .insert(fixture.game.join(map.file_name()), None);
  }
  record.save(&fixture.record).unwrap();

  let written: serde_json::Value =
    serde_json::from_slice(&fs::read(&fixture.record).unwrap()).unwrap();
  let mut keys: Vec<&String> = written["maps"].as_object().unwrap().keys().collect();
  keys.sort();
  assert_eq!(keys, ["dlHideout", "start"]);
  assert!(written["sandbox"]["installed"].is_object());
  assert_eq!(Record::load(&fixture.record).unwrap(), record);
}
