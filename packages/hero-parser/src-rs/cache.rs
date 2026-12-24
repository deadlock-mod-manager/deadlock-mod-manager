use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use vpk_parser::{VpkEntry, VpkParser};

type CacheKey = (PathBuf, u64);

pub struct VpkEntryCache {
    entries: Mutex<HashMap<CacheKey, Arc<Vec<VpkEntry>>>>,
}

impl VpkEntryCache {
    pub fn new() -> Self {
        Self {
            entries: Mutex::new(HashMap::new()),
        }
    }

    pub fn get_or_parse(&self, vpk_path: &Path) -> Option<Arc<Vec<VpkEntry>>> {
        let modified = get_file_modified_secs(vpk_path);
        let cache_key = (vpk_path.to_path_buf(), modified);

        {
            let cache = self.entries.lock().unwrap();
            if let Some(entries) = cache.get(&cache_key) {
                return Some(Arc::clone(entries));
            }
        }

        match VpkParser::parse_directory_from_file(vpk_path) {
            Ok(entries) => {
                let entries = Arc::new(entries);
                let mut cache = self.entries.lock().unwrap();
                cache.insert(cache_key, Arc::clone(&entries));
                Some(entries)
            }
            Err(_) => None,
        }
    }

    pub fn clear(&self) -> usize {
        let mut cache = self.entries.lock().unwrap();
        let count = cache.len();
        cache.clear();
        count
    }
}

fn get_file_modified_secs(path: &Path) -> u64 {
    std::fs::metadata(path)
        .and_then(|m| m.modified())
        .map(|t| {
            t.duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs()
        })
        .unwrap_or(0)
}
