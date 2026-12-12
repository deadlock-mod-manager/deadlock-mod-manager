use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use ts_rs::TS;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct BuilderSite {
  pub id: &'static str,
  pub name: &'static str,
  pub homepage: &'static str,
  pub origins: &'static [&'static str],
}

pub const SITES: &[BuilderSite] = &[BuilderSite {
  id: "deadlockforge",
  name: "DeadlockForge",
  homepage: "https://deadlockforge.net",
  origins: &["https://deadlockforge.net", "https://www.deadlockforge.net"],
}];

#[derive(Deserialize, TS)]
#[ts(export)]
pub struct BuilderGrant {
  pub id: String,
  pub origins: Vec<String>,
}

impl BuilderSite {
  pub fn granted_by(&self, grants: &[BuilderGrant]) -> bool {
    grants
      .iter()
      .any(|grant| grant.id == self.id && grant.origins == self.origins)
  }
}

pub fn launch_site(path: &str) -> Option<BuilderSite> {
  let id = match path {
    "//forge/launch" => "deadlockforge",
    _ => path.strip_prefix("//builders/launch?id=")?,
  };
  SITES.iter().copied().find(|site| site.id == id)
}

// A cold launch reaches Rust before the webview subscribes.
static PENDING: Mutex<Vec<BuilderSite>> = Mutex::new(Vec::new());

pub fn queue_launch(site: BuilderSite) -> bool {
  let Ok(mut pending) = PENDING.lock() else {
    return false;
  };
  if pending.contains(&site) {
    return false;
  }
  pending.push(site);
  true
}

#[tauri::command]
pub fn take_builder_launches() -> Vec<BuilderSite> {
  PENDING
    .lock()
    .map(|mut queue| std::mem::take(&mut *queue))
    .unwrap_or_default()
}

#[tauri::command]
pub fn list_builder_sites() -> &'static [BuilderSite] {
  SITES
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn launch_links_only_select_known_builders() {
    assert_eq!(
      launch_site("//builders/launch?id=deadlockforge"),
      launch_site("//forge/launch")
    );
    for path in [
      "//forge/launch-other",
      "//builders/launch?id=unknown",
      "//builders/launch?id=deadlockforge&origin=https://example.com",
    ] {
      assert!(launch_site(path).is_none());
    }
  }

  #[test]
  fn each_origin_identifies_one_builder() {
    let mut ids = std::collections::HashSet::new();
    let mut origins = std::collections::HashSet::new();
    for site in SITES {
      assert!(ids.insert(site.id));
      assert!(site.origins.contains(&site.homepage));
      for &origin in site.origins {
        assert!(origins.insert(origin));
        let url = reqwest::Url::parse(origin).unwrap();
        assert_eq!(url.scheme(), "https");
        assert_eq!(url.origin().ascii_serialization(), origin);
      }
    }
  }
}
