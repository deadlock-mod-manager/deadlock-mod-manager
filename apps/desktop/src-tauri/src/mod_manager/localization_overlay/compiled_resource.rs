use super::{Kv3Encoding, Kv3Value, Resource, kv3};
use crate::errors::Error;
use crate::idle_release::IdleRelease;
use sha2::{Digest, Sha256};
use std::{
  collections::{HashMap, VecDeque},
  sync::{Arc, LazyLock, Mutex},
  time::Duration,
};

pub(super) struct Decoded {
  pub format: kv3::Format,
  pub root: Kv3Value,
  pub encoding: Kv3Encoding,
}

// Cache only successful authoritative parses, by exact DATA bytes. A process
// restart after parser/rule changes naturally invalidates every entry.
// The current hero registry charges about 44 MiB including encoding metadata;
// keep enough headroom so vanilla heroes/abilities tables and active models
// coexist without evicting each other during profile checks.
const MAX_BYTES: usize = 192 * 1024 * 1024;
const MAX_ENTRIES: usize = 64;

#[derive(Default)]
struct ParseCache {
  map: HashMap<[u8; 32], (Arc<Decoded>, usize, u64)>,
  order: VecDeque<([u8; 32], u64)>,
  clock: u64,
  bytes: usize,
}

static CACHE: LazyLock<Mutex<ParseCache>> = LazyLock::new(Mutex::default);
static IDLE: IdleRelease = IdleRelease::new(Duration::from_secs(120), || {
  if let Ok(mut cache) = CACHE.lock() {
    *cache = ParseCache::default();
  }
});

impl ParseCache {
  fn touch(&mut self, key: [u8; 32]) -> u64 {
    // Before the push: the map takes the new stamp only after this returns.
    if self.order.len() >= MAX_ENTRIES * 8 {
      self.compact_order();
    }
    self.clock = self.clock.wrapping_add(1);
    self.order.push_back((key, self.clock));
    self.clock
  }

  fn compact_order(&mut self) {
    self
      .order
      .retain(|(key, stamp)| self.map.get(key).is_some_and(|entry| entry.2 == *stamp));
  }

  fn get(&mut self, key: &[u8; 32]) -> Option<Arc<Decoded>> {
    if !self.map.contains_key(key) {
      return None;
    }
    let stamp = self.touch(*key);
    let entry = self.map.get_mut(key)?;
    entry.2 = stamp;
    Some(Arc::clone(&entry.0))
  }

  fn insert(&mut self, key: [u8; 32], decoded: Arc<Decoded>, size: usize) {
    if self.get(&key).is_some() || size > MAX_BYTES {
      return;
    }
    while self.bytes + size > MAX_BYTES || self.map.len() >= MAX_ENTRIES {
      let Some((candidate, stamp)) = self.order.pop_front() else {
        break;
      };
      let is_live = self
        .map
        .get(&candidate)
        .is_some_and(|entry| entry.2 == stamp);
      if !is_live {
        continue;
      }
      if let Some((_, removed, _)) = self.map.remove(&candidate) {
        self.bytes -= removed;
      }
    }
    let stamp = self.touch(key);
    self.bytes += size;
    self.map.insert(key, (decoded, size, stamp));
  }
}

/// Conservatively charge both the value and parallel encoding allocations.
fn charge(value: &Kv3Value) -> usize {
  256usize.saturating_add(match value {
    Kv3Value::String(value) => value.capacity(),
    Kv3Value::Binary(bytes) => bytes.capacity(),
    Kv3Value::Array(values) => values.capacity().saturating_mul(256).saturating_add(
      values
        .iter()
        .map(charge)
        .fold(0usize, usize::saturating_add),
    ),
    Kv3Value::Object(fields) => fields.capacity().saturating_mul(256).saturating_add(
      fields
        .iter()
        .map(|(key, value)| {
          key
            .capacity()
            .saturating_mul(2)
            .saturating_add(charge(value))
        })
        .fold(0usize, usize::saturating_add),
    ),
    _ => 0,
  })
}

/// Decode only the KV3 value tree from a resource's DATA block without building
/// wire-encoding metadata or polluting the preserving `ParseCache`.
pub(super) fn decode_value(bytes: &[u8], source: &str) -> Result<Kv3Value, Error> {
  let resource = Resource::parse(bytes)
    .map_err(|error| Error::ModInvalid(format!("Failed to parse {source}: {error}")))?;
  let data = resource
    .data_block()
    .map_err(|error| Error::ModInvalid(format!("Failed to read {source} DATA block: {error}")))?;
  kv3::decode(data)
    .map_err(|error| Error::ModInvalid(format!("Failed to decode {source}: {error}")))
}

/// Decode only the KV3 value tree without decompressing `BINARY_BLOB` payloads
/// (for metadata-only readers such as `.vnmclip_c` skeleton/track inspection).
pub(super) fn decode_value_without_blobs(bytes: &[u8], source: &str) -> Result<Kv3Value, Error> {
  let resource = Resource::parse(bytes)
    .map_err(|error| Error::ModInvalid(format!("Failed to parse {source}: {error}")))?;
  let data = resource
    .data_block()
    .map_err(|error| Error::ModInvalid(format!("Failed to read {source} DATA block: {error}")))?;
  kv3::decode_without_blobs(data)
    .map_err(|error| Error::ModInvalid(format!("Failed to decode {source}: {error}")))
}

pub(super) fn decode(bytes: &[u8], source: &str) -> Result<Arc<Decoded>, Error> {
  let resource = Resource::parse(bytes)
    .map_err(|error| Error::ModInvalid(format!("Failed to parse {source}: {error}")))?;
  let data = resource
    .data_block()
    .map_err(|error| Error::ModInvalid(format!("Failed to read {source} DATA block: {error}")))?;
  let key: [u8; 32] = Sha256::digest(data).into();
  IDLE.touch();
  if let Some(decoded) = CACHE.lock().ok().and_then(|mut cache| cache.get(&key)) {
    return Ok(decoded);
  }
  let format = kv3::Format::from_payload(data)
    .map_err(|error| Error::ModInvalid(format!("Failed to read {source} KV3 format: {error}")))?;
  let (root, encoding) = kv3::decode_preserving(data)
    .map_err(|error| Error::ModInvalid(format!("Failed to decode {source}: {error}")))?;
  let size = charge(&root);
  let decoded = Arc::new(Decoded {
    format,
    root,
    encoding,
  });
  if let Ok(mut cache) = CACHE.lock() {
    cache.insert(key, Arc::clone(&decoded), size);
  }
  IDLE.touch();
  Ok(decoded)
}

#[cfg(test)]
mod tests {
  use super::super::tests::compiled_resource;
  use super::*;

  #[test]
  fn exact_payloads_reuse_parses_and_edits_invalidate_them() {
    let first = compiled_resource(vec![("value".into(), Kv3Value::Int(1))]);
    let second = compiled_resource(vec![("value".into(), Kv3Value::Int(2))]);
    let decoded = decode(&first, "first").unwrap();
    let key = |bytes: &[u8]| -> [u8; 32] {
      Sha256::digest(Resource::parse(bytes).unwrap().data_block().unwrap()).into()
    };
    // Other decoder tests may legitimately evict a process-cache entry between
    // calls. Test reuse in an isolated cache and decoded values through the API.
    let mut cache = ParseCache::default();
    let first_size = charge(&decoded.root);
    cache.insert(key(&first), Arc::clone(&decoded), first_size);
    assert!(Arc::ptr_eq(&decoded, &cache.get(&key(&first)).unwrap()));
    assert!(cache.get(&key(&second)).is_none());
    let repeated = decode(&first, "another provider").unwrap();
    assert_eq!(decoded.root, repeated.root);
    let changed = decode(&second, "changed").unwrap();
    assert_eq!(decoded.root.get("value"), Some(&Kv3Value::Int(1)));
    assert_eq!(changed.root.get("value"), Some(&Kv3Value::Int(2)));
    let changed_size = charge(&changed.root);
    cache.insert(key(&second), Arc::clone(&changed), changed_size);
    assert!(Arc::ptr_eq(&changed, &cache.get(&key(&second)).unwrap()));
    assert!(decode(&first[..first.len() - 1], "truncated").is_err());
  }

  #[test]
  fn least_recently_used_entries_are_evicted_and_large_trees_are_not_retained() {
    let bytes = compiled_resource(vec![("value".into(), Kv3Value::Int(1))]);
    let decoded = decode(&bytes, "cache test").unwrap();
    let decoded_size = charge(&decoded.root);
    let mut cache = ParseCache::default();
    for index in 0..MAX_ENTRIES {
      cache.insert([index as u8; 32], Arc::clone(&decoded), decoded_size);
    }
    cache.get(&[0; 32]).unwrap();
    cache.insert([MAX_ENTRIES as u8; 32], Arc::clone(&decoded), decoded_size);
    assert!(cache.get(&[1; 32]).is_none());
    assert!(cache.get(&[0; 32]).is_some());
    let oversized = Arc::new(Decoded {
      format: decoded.format,
      root: Kv3Value::Binary(vec![0; MAX_BYTES]),
      encoding: decoded.encoding.clone(),
    });
    let oversized_size = charge(&oversized.root);
    cache.insert([255; 32], oversized, oversized_size);
    assert!(cache.get(&[255; 32]).is_none());
    assert!(cache.bytes <= MAX_BYTES);
  }
}
